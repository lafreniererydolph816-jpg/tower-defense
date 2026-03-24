import { COLS, ROWS } from './config.js';
import { getBuilding, countBuildingInstances } from './map.js';
import { BUILDINGS } from './buildings.js';
import {
  getGoldEcoMult, getWoodEcoMult, getBuildCostMult, getUpgradeCostMult,
  getBaseGoldMult, getBaseWoodMult, getWallHpMult, getWorkerRepairMult,
  getBountyTier, getLootDeathChance,
  ignoreBuildCountStacking,
} from './talents.js';

// ══════════════════════════════════════════════════════
//  初始资源 & 基础产出
// ══════════════════════════════════════════════════════
const STARTING = { gold: 300, wood: 300 };

// 基础资源生成速率：原来基础值改为一半
const BASE_GOLD_RATE = 8;
const BASE_WOOD_RATE = 8;

let gold = STARTING.gold;
let wood = STARTING.wood;

// ══════════════════════════════════════════════════════
//  经济建筑全局升级系统
//
//  升级对全图所有同类建筑实例立即生效。
//  等级范围：1 ~ MAX_LEVEL
// ══════════════════════════════════════════════════════

export const MAX_LEVEL = 50;

// 当前全局升级等级
const upgradeLevel = {
  gold_mine:   1,
  lumber_mill: 1,
  wall:        1,
  worker_hut:  1,
  arrow_tower:  1,
  cannon_tower: 1,
};

// 各类型升级费用基数（每级 × 1.10 递增）
const UPGRADE_COST_BASE = {
  gold_mine:   { gold: 150, wood: 100 },
  lumber_mill: { gold: 100, wood: 150 },
  wall:        { gold: 80,  wood: 80  },
  worker_hut:  { gold: 120, wood: 100 },
  arrow_tower:  { gold: 200, wood: 120 },
  cannon_tower: { gold: 320, wood: 220 },
};

// 各类型新建实例的基础造价（与侧栏升级等级无关，仅受数量叠价与天赋影响）
const BUILD_COST_BASE = {
  // 资源型建筑：按需求建造价格减半
  gold_mine:   { gold: 40,  wood: 25  },
  lumber_mill: { gold: 25,  wood: 40  },
  wall:        { gold: 30,  wood: 30  },
  worker_hut:  { gold: 120, wood: 100 },
};

// ── 公式 ──────────────────────────────────────────────

/** 指定类型当前等级下每实例每秒产出（非经济建筑返回 0） */
export function getCurrentIncome(type) {
  if (type !== 'gold_mine' && type !== 'lumber_mill') return 0;
  const lv = upgradeLevel[type] ?? 1;
  // 资源型建筑：产出速度减半
  return 4 + (lv - 1) * 1.5;
}

/** 当前工人修复速率（HP/秒，含天赋） */
export function getWorkerRepairRate() {
  const lv = upgradeLevel.worker_hut ?? 1;
  const base = 20 + (lv - 1) * 10;
  return base * getWorkerRepairMult();
}

// ── 攻击塔升级倍率（全局）──────────────────────────────
// 这里提供一个轻量“侧栏升级”系统，让箭塔/炮塔也能像经济建筑一样升级。
// 说明：升级是全局生效（对所有同类塔同等提升），与“每个格子独立的优先攻击目标”解耦。
export function getTowerUpgradeDmgMult(type) {
  const lv = upgradeLevel[type] ?? 1;
  if (type === 'arrow_tower') return 1 + (lv - 1) * 0.10;
  if (type === 'cannon_tower') return 1 + (lv - 1) * 0.07;
  return 1;
}

export function getTowerUpgradeAspdMult(type) {
  const lv = upgradeLevel[type] ?? 1;
  if (type === 'arrow_tower') return 1 + (lv - 1) * 0.05;
  if (type === 'cannon_tower') return 1 + (lv - 1) * 0.10;
  return 1;
}

/** 当前围墙升级等级对应的单格血量（含天赋「夯土」等） */
export function getWallHp() {
  const lv = upgradeLevel.wall ?? 1;
  const base = 500 + (lv - 1) * 150;
  return Math.round(base * getWallHpMult());
}

/** 升到下一级所需资源（已达最高级则返回 null） */
export function getUpgradeCost(type) {
  const lv = upgradeLevel[type] ?? 1;
  if (lv >= MAX_LEVEL) return null;
  const base  = UPGRADE_COST_BASE[type];
  if (!base) return null;
  const scale = Math.pow(1.10, lv - 1);
  // 仅资源型建筑（金矿/伐木场）升级成本提升到原来的 120%
  const resourceUpgradeMult = (type === 'gold_mine' || type === 'lumber_mill') ? 1.2 : 1;
  const um    = getUpgradeCostMult();
  return {
    gold: Math.floor(base.gold * scale * resourceUpgradeMult * um),
    wood: Math.floor(base.wood * scale * resourceUpgradeMult * um),
  };
}

/**
 * 放置一个该类型实例的建造费用。
 * 规则：该类型基础造价 × 建造天赋倍率 × 数量叠价（与侧栏升级等级无关）。
 */
export function getBuildCost(type) {
  const base = BUILD_COST_BASE[type] ?? BUILDINGS[type]?.cost ?? {};
  const bm = getBuildCostMult();
  const g = base.gold ?? 0;
  const w = base.wood ?? 0;

  // 叠价：已建造数量 ≥ 5 时，每多一个 ×1.15（第 1～5 个不叠价）
  const existing   = countBuildingInstances(type);
  const stackMult  = ignoreBuildCountStacking() ? 1 : (existing >= 5 ? Math.pow(1.15, existing - 4) : 1);

  return {
    gold: Math.floor(g * bm * stackMult),
    wood: Math.floor(w * bm * stackMult),
  };
}

/** 当前升级等级 */
export function getUpgradeLevel(type) {
  return upgradeLevel[type] ?? 1;
}

/** 尝试升级：检查资源并扣费。@returns {boolean} */
export function upgradeEcoBuilding(type) {
  const cost = getUpgradeCost(type);
  if (!cost) return false;                // 已满级
  if (!canAfford(cost)) return false;
  spend(cost);
  upgradeLevel[type] = (upgradeLevel[type] ?? 1) + 1;
  return true;
}

/** 重置升级等级（重新开始游戏时调用） */
export function resetUpgrades() {
  upgradeLevel.gold_mine   = 1;
  upgradeLevel.lumber_mill = 1;
  upgradeLevel.wall        = 1;
  upgradeLevel.worker_hut  = 1;
  upgradeLevel.arrow_tower  = 1;
  upgradeLevel.cannon_tower = 1;
}

// ── 资源查询 ───────────────────────────────────────────

export function getGold()  { return Math.floor(gold); }
export function getWood()  { return Math.floor(wood); }

export function canAfford(cost = {}) {
  return gold >= (cost.gold || 0) && wood >= (cost.wood || 0);
}

export function spend(cost = {}) {
  if (!canAfford(cost)) return false;
  gold -= (cost.gold || 0);
  wood -= (cost.wood || 0);
  return true;
}

/** 发放资源（试炼失败退款、天赋立即获得等） */
export function grantResources({ gold: g = 0, wood: w = 0 } = {}) {
  gold += g;
  wood += w;
}

// ── 击杀类天赋（赏金 / 战利品）节流 ────────────────────
let _bountyWinStart = 0;
let _bountyWinGold  = 0;

export function tryKillTalentBonuses() {
  const now = performance.now();
  if (now - _bountyWinStart > 1000) {
    _bountyWinStart = now;
    _bountyWinGold  = 0;
  }
  const lc = getLootDeathChance();
  if (lc > 0 && Math.random() < lc && _bountyWinGold < 8) {
    grantResources({ gold: 1 });
    _bountyWinGold += 1;
  }
  const bt = getBountyTier();
  if (bt > 0 && Math.random() < 0.1 * bt && _bountyWinGold < 8) {
    grantResources({ gold: 2 });
    _bountyWinGold += 2;
  }
}

export function resetEconomy() {
  gold = STARTING.gold;
  wood = STARTING.wood;
}

// ── 产出 ──────────────────────────────────────────────

export function updateEconomy(dt) {
  gold += BASE_GOLD_RATE * dt * getBaseGoldMult();
  wood += BASE_WOOD_RATE * dt * getBaseWoodMult();

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const b = getBuilding(col, row);
      if (!b?.type) continue;
      const income = getCurrentIncome(b.type);   // 0 for non-eco types (8+... only for eco)
      if (!income) continue;
      const n = b.instances.length;
      if (b.type === 'gold_mine')   gold += income * n * dt * getGoldEcoMult();
      if (b.type === 'lumber_mill') wood += income * n * dt * getWoodEcoMult();
    }
  }
}

export function getIncomeRates() {
  let goldRate = BASE_GOLD_RATE * getBaseGoldMult();
  let woodRate = BASE_WOOD_RATE * getBaseWoodMult();
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const b = getBuilding(col, row);
      if (!b?.type) continue;
      const income = getCurrentIncome(b.type);
      if (!income) continue;
      const n = b.instances.length;
      if (b.type === 'gold_mine')   goldRate += income * n * getGoldEcoMult();
      if (b.type === 'lumber_mill') woodRate += income * n * getWoodEcoMult();
    }
  }
  return { goldRate, woodRate };
}
