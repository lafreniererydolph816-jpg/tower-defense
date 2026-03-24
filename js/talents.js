// ══════════════════════════════════════════════════════
//  本局全局天赋（核心突破后五选一）
// ══════════════════════════════════════════════════════

import { countWallInstances } from './map.js';

/**
 * @typedef {{
 *   id: string, name: string, desc: string, mutexGroup?: string,
 *   breakthroughTargets?: number[],
 *   apply: (mult?: number) => void
 * }} TalentDef
 *
 * 升至 Lv4 与 Lv5 共用同一批天赋时：将 `breakthroughTargets` 设为 `[4, 5]`。
 * 随机选项时会自动排除本局已选过的同池天赋（互斥）。
 */

const mod = {
  towerDmg:       1,
  towerAspd:      1,
  critChance:     0,
  critMult:       1.5,
  eliteBossDmg:   1,
  towerRange:     0,
  wallHp:         1,
  wallDr:         0,
  wallReflect:    0,
  wallMonsterDmg: 0,
  coreDr:         0,
  workerRepair:   1,
  goldEco:        1,
  woodEco:        1,
  buildCost:      1,
  upgradeCost:    1,
  baseGold:       1,
  baseWood:       1,
  operationSec:   0,
};

let selectedIds = [];

/** 供「收割」读取击杀点（避免 talents↔breakthrough 循环依赖，由 main 注入） */
let _reapKillSupplier = () => 0;

function _resetMods() {
  mod.towerDmg       = 1;
  mod.towerAspd      = 1;
  mod.critChance     = 0;
  mod.critMult       = 1.5;
  mod.eliteBossDmg   = 1;
  mod.towerRange     = 0;
  mod.wallHp         = 1;
  mod.wallDr         = 0;
  mod.wallReflect    = 0;
  mod.wallMonsterDmg = 0;
  mod.coreDr         = 0;
  mod.workerRepair   = 1;
  mod.goldEco        = 1;
  mod.woodEco        = 1;
  mod.buildCost      = 1;
  mod.upgradeCost    = 1;
  mod.baseGold       = 1;
  mod.baseWood       = 1;
  mod.operationSec   = 0;
  mod._corpseExplosionRatio = 0;
  mod._bleedDmgBonus        = 0;
  mod._noBuildStack         = false;
  mod._tofuTowerDmgFactor   = 1;
  mod._globalMonsterSlow    = 0;
  mod._coreArmedDmg         = 0;
  mod._brExecute            = false;
  mod._brArmorBreak         = false;
  mod._brDmgVsLowHpMult     = 1;
  mod._brDmgVsHighHpMult    = 1;
  mod._brRuinNormal         = 0;
  mod._brRuinBoss           = 0;
  mod._luckyCritDouble      = false;
  mod._buildingWideDr       = 0;
  mod._reapPerKill          = 0;
}

/**
 * 开局前预选天赋池（共 30 条，在主菜单天赋选择界面使用）。
 * 注意：此池不参与局内突破试炼抽取。
 */
export const TALENT_POOL = [
  { id: 'ATK_01', name: '精准', desc: '所有攻击塔攻击力 +6%', mutexGroup: 'dmg_line',
    apply: () => { mod.towerDmg *= 1.06; } },
  { id: 'ATK_02', name: '速射', desc: '所有攻击塔攻速 +8%', mutexGroup: 'spd_line',
    apply: () => { mod.towerAspd *= 1.08; } },
  { id: 'ATK_03', name: '重炮', desc: '攻击塔攻击力 +12%，攻速 −4%', mutexGroup: 'spd_line',
    apply: () => { mod.towerDmg *= 1.12; mod.towerAspd *= 0.96; } },
  { id: 'ATK_04', name: '幸运一击', desc: '攻击塔 +8% 暴击率（上限 35%）', mutexGroup: 'crit_r',
    apply: () => { mod.critChance = Math.min(0.35, mod.critChance + 0.08); } },
  { id: 'ATK_05', name: '致命', desc: '暴击伤害 +20%',
    apply: () => { mod.critMult *= 1.2; } },
  { id: 'ATK_06', name: '猎首', desc: '对 Boss / 精英伤害 +12%',
    apply: () => { mod.eliteBossDmg *= 1.12; } },
  { id: 'ATK_07', name: '赏金', desc: '塔击杀 10% 几率 +2 金（内置节流）',
    apply: () => { mod._bounty = (mod._bounty || 0) + 1; } },
  { id: 'ATK_08', name: '穿透意图', desc: '箭塔攻击范围 +0.5 格', mutexGroup: 'rng',
    apply: () => { mod.towerRange += 0.5; } },
  { id: 'ATK_09', name: '溅射心得', desc: '炮塔伤害 +5%',
    apply: () => { mod._cannonBonus = (mod._cannonBonus || 0) + 0.05; } },
  { id: 'ATK_10', name: '压制', desc: '塔伤 12% 几率使目标减速 20%（2s，Boss 减半）',
    apply: () => { mod._slowOnHit = (mod._slowOnHit || 0) + 0.12; } },

  { id: 'DEF_01', name: '夯土', desc: '围墙最大生命 +8%',
    apply: () => { mod.wallHp *= 1.08; } },
  { id: 'DEF_02', name: '铁壁', desc: '围墙受到的伤害 −6%',
    apply: () => { mod.wallDr = Math.min(0.25, mod.wallDr + 0.06); } },
  { id: 'DEF_03', name: '刺甲', desc: '围墙受击时反弹 15% 伤害给攻击者',
    apply: () => { mod.wallReflect = Math.max(mod.wallReflect, 0.15); } },
  { id: 'DEF_04', name: '核心庇护', desc: '核心受到的伤害 −8%',
    apply: () => { mod.coreDr = Math.min(0.2, mod.coreDr + 0.08); } },
  { id: 'DEF_05', name: '余烬', desc: '墙被摧毁时对周围造成溅射（由战斗系统处理标记）',
    apply: () => { mod._wallDeathNova = true; } },
  { id: 'DEF_06', name: '工兵协同', desc: '工人修理速度 +15%',
    apply: () => { mod.workerRepair *= 1.15; } },
  { id: 'DEF_07', name: '紧急包扎', desc: '工人修理速度 +10%',
    apply: () => { mod.workerRepair *= 1.10; } },
  { id: 'DEF_08', name: '以守为攻', desc: '每 10 段墙实例使所有塔伤害 +1%（上限 +5%）',
    apply: () => { mod._wallStacksAtk = true; } },
  { id: 'DEF_09', name: '缓冲层', desc: '核心最大生命 +5%，并回复部分生命',
    apply: () => { mod._coreHpBonus = (mod._coreHpBonus || 0) + 0.05; } },
  { id: 'DEF_10', name: '威慑', desc: '怪物对围墙造成的伤害 −5%',
    apply: () => { mod.wallMonsterDmg = Math.min(0.25, mod.wallMonsterDmg + 0.05); } },

  { id: 'ECO_01', name: '金矿脉', desc: '金矿产出 +10%',
    apply: () => { mod.goldEco *= 1.10; } },
  { id: 'ECO_02', name: '林场', desc: '伐木场产出 +10%',
    apply: () => { mod.woodEco *= 1.10; } },
  { id: 'ECO_03', name: '薄利多销', desc: '建造费用 −5%',
    apply: () => { mod.buildCost *= 0.95; } },
  { id: 'ECO_04', name: '议价', desc: '侧边栏升级费用 −5%',
    apply: () => { mod.upgradeCost *= 0.95; } },
  { id: 'ECO_05', name: '双收', desc: '金与木产出各 +6%',
    apply: () => { mod.goldEco *= 1.06; mod.woodEco *= 1.06; } },
  { id: 'ECO_06', name: '节支', desc: '基础金木收入 +5%',
    apply: () => { mod.baseGold *= 1.05; mod.baseWood *= 1.05; } },
  { id: 'ECO_07', name: '战利品习惯', desc: '单位死亡 1.5% 几率 +1 金（每秒上限 8）',
    apply: () => { mod._lootChance = (mod._lootChance || 0) + 0.015; } },
  { id: 'ECO_08', name: '运营延长', desc: '运营阶段时长 +3 秒',
    apply: () => { mod.operationSec += 3; } },
  { id: 'ECO_09', name: '初始积蓄', desc: '立即获得金 +80、木 +60（每场仅首次选取生效）',
    apply: () => { /* 在 pickTalent 内单独处理 */ } },
  { id: 'ECO_10', name: '税免', desc: '下 2 次放置建筑费用 −100%',
    apply: () => { mod._freeBuilds = (mod._freeBuilds || 0) + 2; } },
];

/**
 * Lv4/Lv5 八项突破天赋的数值唯一源（界面文案请与此一致）。
 * 斩杀/破甲/半血分界等在 `damageMonster` 中读取对应 getter。
 */
const BRK45_NUM = {
  executeHpRatio:   0.2,
  armorSetRatio:    0.7,
  hpHalfRatio:      0.5,
  grievousDmgMult:  1.3,
  cutdownDmgMult:   1.3,
  ruinFracNormal:   0.05,
  ruinFracBoss:     0.005,
  wallWideDr:       0.2,
  reapPerKillPoint: 0.00005,
  /** 「幸运」暴击伤害倍率（×1.5，约 150% 普攻期望） */
  luckyCritMult:    1.5,
};

/**
 * 局内突破试炼天赋池。
 * - `breakthroughTargets: [2, 3]`：升至 Lv2、Lv3。
 * - `breakthroughTargets: [4, 5]`：Lv4 与 Lv5 共用同一池（8 项），本局已选 id 不会在另一次 Lv4/Lv5 突破中再出现。
 * apply(mult) 中 mult 为 1 或 2（「厚积薄发」仅对 Lv2/Lv3 池生效）。
 * @type {TalentDef[]}
 */
export const BREAKTHROUGH_TALENT_POOL = [
  {
    id:   'BRK_HARVEST',
    name: '丰收',
    desc: '立即获得当前金、木各 2.5 倍的物资；若本次突破受「厚积薄发」数值翻倍，则为各 5 倍',
    breakthroughTargets: [2, 3],
    apply() { /* 在 pickTalent 内按当前资源结算 */ },
  },
  {
    id:   'BRK_CORPSE',
    name: '尸爆',
    desc: '击杀怪物时，对周围 1 格内其他怪物造成该怪最大生命 15% 的伤害；翻倍为 30%',
    breakthroughTargets: [2, 3],
    apply(mult = 1) { mod._corpseExplosionRatio = 0.15 * mult; },
  },
  {
    id:   'BRK_BLEED',
    name: '流血',
    desc: '所有防御塔造成伤害时额外附加 15% 伤害；翻倍为 30%',
    breakthroughTargets: [2, 3],
    apply(mult = 1) { mod._bleedDmgBonus = 0.15 * mult; },
  },
  {
    id:   'BRK_TOFU',
    name: '豆腐渣',
    desc: '建造数量不再影响建造所需资源；防御塔伤害变为原来的三分之一；翻倍为三分之二',
    breakthroughTargets: [2, 3],
    apply(mult = 1) { mod._noBuildStack = true; mod._tofuTowerDmgFactor = mult >= 2 ? 2 / 3 : 1 / 3; },
  },
  {
    id:   'BRK_ICE',
    name: '冰封',
    desc: '场上怪物移速与攻击速度减慢 15%；翻倍为 30%',
    breakthroughTargets: [2, 3],
    apply(mult = 1) { mod._globalMonsterSlow = 0.15 * mult; },
  },
  {
    id:   'BRK_ARMED',
    name: '武装',
    desc: '核心获得攻击：射程 10 格，伤害 300，攻速 0.1/s，命中时 1 格溅射；翻倍时伤害 600',
    breakthroughTargets: [2, 3],
    apply(mult = 1) { mod._coreArmedDmg = 300 * mult; },
  },

  // ── Lv4/Lv5 共用池（8 项；同 id 本局仅可选一次；不参与厚积薄发翻倍）────────
  {
    id:   'BRK45_EXECUTE',
    name: '斩杀',
    desc:
      '任意攻击结算时：若目标当前生命比例 ≤20%，则直接斩杀（塔、炮弹、核心武装、尸爆、围墙反弹等均算；Boss/精英/普通均生效）。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._brExecute = true; },
  },
  {
    id:   'BRK45_ARMOR',
    name: '破甲',
    desc:
      '对当前满血目标造成的「有效伤害」不扣本条基础数值，而是将生命设为最大生命的 70%。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._brArmorBreak = true; },
  },
  {
    id:   'BRK45_GRIEVOUS',
    name: '重伤',
    desc:
      '对半血及以下（当前生命比例 ≤50%）的目标，伤害提高 30%。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._brDmgVsLowHpMult = BRK45_NUM.grievousDmgMult; },
  },
  {
    id:   'BRK45_CUTDOWN',
    name: '砍倒',
    desc:
      '对半血以上（当前生命比例 >50%）的目标，伤害提高 30%。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._brDmgVsHighHpMult = BRK45_NUM.cutdownDmgMult; },
  },
  {
    id:   'BRK45_RUIN',
    name: '破败',
    desc:
      '除喷火器持续伤害外，每次造成伤害额外附加目标「当前生命」的 5%（取整）；对 Boss 仅 0.5%。精英与普通怪按 5%。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() {
      mod._brRuinNormal = BRK45_NUM.ruinFracNormal;
      mod._brRuinBoss   = BRK45_NUM.ruinFracBoss;
    },
  },
  {
    id:   'BRK45_LUCKY',
    name: '幸运',
    desc:
      '暴击率翻倍（上限 100%）；暴击伤害倍率固定为 ×1.5（约等于 150% 普攻伤害的暴击效能），不再使用「致命」等叠加后的暴击倍率。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._luckyCritDouble = true; },
  },
  {
    id:   'BRK45_WALLDR',
    name: '城墙',
    desc:
      '地图上所有建筑格（矿场、伐木场、围墙、工人小屋、箭塔、炮塔等）受到的伤害降低 20%；核心建筑不受本天赋影响。' +
      '不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._buildingWideDr = BRK45_NUM.wallWideDr; },
  },
  {
    id:   'BRK45_REAP',
    name: '收割',
    desc:
      '本局击杀点每 1 点使对怪物的伤害乘算 +0.005%（公式 ×(1 + 击杀点×0.00005)，与突破试炼击杀点计法一致）。' +
      '与重伤/砍倒在同一乘区叠在基础伤害上，破败为当前生命百分比附加。不参与厚积薄发翻倍。',
    breakthroughTargets: [4, 5],
    apply() { mod._reapPerKill = BRK45_NUM.reapPerKillPoint; },
  },
];

/**
 * 第 1 次突破固定展示的三个元天赋（改变后续突破行为的 meta 选项）。
 * 这些天赋不经过 pickTalent，由 breakthrough.js 直接处理 metaState。
 */
export const FIRST_BREAKTHROUGH_TALENTS = [
  {
    id:   'BRK_META_SIXDRAW',
    name: '眼界大开',
    desc: '后续每次突破展示六个天赋选项（原为四个）',
  },
  {
    id:   'BRK_META_DUALPICK',
    name: '兼收并蓄',
    desc: '后续两次突破（升至核心 Lv2、Lv3）可同时各选两个天赋；升至 Lv4 起不再生效',
  },
  {
    id:   'BRK_META_DOUBLEVAL',
    name: '厚积薄发',
    desc: '下一次突破中，升至核心 Lv2、Lv3 的天赋数值效果翻倍；Lv4/Lv5 专属天赋不翻倍',
  },
];

// byId 同时包含开局天赋池和突破天赋池，确保 pickTalent 能查到两侧天赋
// 必须放在两个池声明之后，避免 TDZ ReferenceError
const byId = Object.fromEntries(
  [...TALENT_POOL, ...BREAKTHROUGH_TALENT_POOL].map(t => [t.id, t])
);

/** Lv4/Lv5 共用突破天赋：不参与厚积薄发数值翻倍 */
export function isBreakthrough45TalentId(id) {
  const t = byId[id];
  return _isBreakthrough45SharedPool(t);
}

export function resetTalents() {
  selectedIds = [];
  _resetMods();
  mod._bounty = 0;
  mod._cannonBonus = 0;
  mod._slowOnHit = 0;
  mod._wallDeathNova = false;
  mod._wallStacksAtk = false;
  mod._coreHpBonus = 0;
  mod._lootChance = 0;
  mod._freeBuilds = 0;
  mod._eco9Used = false;
  mod._corpseExplosionRatio = 0;
  mod._bleedDmgBonus        = 0;
  mod._noBuildStack         = false;
  mod._tofuTowerDmgFactor   = 1;
  mod._globalMonsterSlow    = 0;
  mod._coreArmedDmg         = 0;
  mod._brExecute            = false;
  mod._brArmorBreak         = false;
  mod._brDmgVsLowHpMult     = 1;
  mod._brDmgVsHighHpMult    = 1;
  mod._brRuinNormal         = 0;
  mod._brRuinBoss           = 0;
  mod._luckyCritDouble      = false;
  mod._buildingWideDr       = 0;
  mod._reapPerKill          = 0;
}

export function getSelectedTalentIds() {
  return [...selectedIds];
}

/**
 * @param {string} id
 * @param {number} [mult=1] 数值倍率（由「厚积薄发」元天赋传入 2）
 * @param {{ gold?: number, wood?: number }} [resourceCtx] 局内即时类天赋用当前资源快照
 * @returns {false | true | { instantGold: number, instantWood: number }}
 */
export function pickTalent(id, mult = 1, resourceCtx = {}) {
  const t = byId[id];
  if (!t || selectedIds.includes(id)) return false;
  if (_isBreakthrough45SharedPool(t)) mult = 1;
  if (id === 'ECO_09') {
    if (mod._eco9Used) return false;
    mod._eco9Used = true;
    selectedIds.push(id);
    return { instantGold: 80, instantWood: 60 };
  }
  if (id === 'BRK_HARVEST') {
    const g = Math.max(0, Math.floor(resourceCtx.gold ?? 0));
    const w = Math.max(0, Math.floor(resourceCtx.wood ?? 0));
    const factor = 2.5 * mult;
    selectedIds.push(id);
    return { instantGold: Math.floor(g * factor), instantWood: Math.floor(w * factor) };
  }
  t.apply(mult);
  selectedIds.push(id);
  return true;
}

/** @param {TalentDef} def */
function _isBreakthrough45SharedPool(def) {
  const t = def.breakthroughTargets;
  return Array.isArray(t) && t.includes(4) && t.includes(5);
}

/**
 * 从局内突破试炼天赋池随机抽取最多 count 个（不重复）。
 * @param {number} [count=4]
 * @param {number} [targetLevel] 本次突破目标核心等级；仅抽取 breakthroughTargets 包含该等级的天赋
 *
 * Lv4/Lv5 共用池：`breakthroughTargets: [4, 5]` 的天赋在本局已选过后，不会在另一次 Lv4/Lv5 突破中再出现。
 */
export function rollTalentChoices(count = 4, targetLevel) {
  let eligible = BREAKTHROUGH_TALENT_POOL.filter(
    def => !def.breakthroughTargets?.length || def.breakthroughTargets.includes(targetLevel),
  );

  if (
    targetLevel != null &&
    (targetLevel === 4 || targetLevel === 5)
  ) {
    eligible = eligible.filter(
      def =>
        !_isBreakthrough45SharedPool(def) || !selectedIds.includes(def.id),
    );
  }

  if (eligible.length === 0) return [];

  let pool = [...eligible];
  const out = [];
  while (out.length < count && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    const [one] = pool.splice(i, 1);
    out.push(one);
  }
  return out;
}

// ── 查询（供各系统读取）──────────────────────────────

export function getTowerDmgMult() {
  let m = mod.towerDmg * (1 + (mod._bleedDmgBonus || 0));
  if (mod._wallStacksAtk) {
    const n = countWallInstances();
    m *= 1 + Math.min(0.05, Math.floor(n / 10) * 0.01);
  }
  m *= (mod._tofuTowerDmgFactor ?? 1);
  return m;
}

export function getTowerAspdMult()    { return mod.towerAspd; }
export function getCritChance() {
  const c = mod.critChance;
  if (mod._luckyCritDouble) return Math.min(1, c * 2);
  return c;
}
export function getCritMult() {
  if (mod._luckyCritDouble) return BRK45_NUM.luckyCritMult;
  return mod.critMult;
}
export function getEliteBossDmgMult()   { return mod.eliteBossDmg; }
export function getTowerRangeBonus()    { return mod.towerRange; }
export function getCannonDmgBonus()     { return mod._cannonBonus || 0; }
export function getSlowOnHitChance()    { return mod._slowOnHit || 0; }

export function getWallHpMult()         { return mod.wallHp; }
export function getWallDamageTakenMult() { return 1 - mod.wallDr; }
export function getWallReflectRatio()   { return mod.wallReflect; }
export function getWallMonsterDmgMult() { return 1 - mod.wallMonsterDmg; }
export function getCoreDamageTakenMult(){ return 1 - mod.coreDr; }

export function getWorkerRepairMult()   { return mod.workerRepair; }

export function getGoldEcoMult()        { return mod.goldEco; }
export function getWoodEcoMult()        { return mod.woodEco; }
export function getBuildCostMult()      { return mod.buildCost; }
export function getUpgradeCostMult()   { return mod.upgradeCost; }
export function getBaseGoldMult()       { return mod.baseGold; }
export function getBaseWoodMult()       { return mod.baseWood; }
export function getOperationBonusSec()  { return mod.operationSec; }

export function getBountyTier()         { return mod._bounty || 0; }
export function getLootDeathChance()    { return mod._lootChance || 0; }
export function hasWallDeathNova()      { return !!mod._wallDeathNova; }
export function getCoreHpBonusRatio()   { return mod._coreHpBonus || 0; }

export function consumeFreeBuild() {
  if (!mod._freeBuilds || mod._freeBuilds <= 0) return false;
  mod._freeBuilds--;
  return true;
}
export function getFreeBuildsLeft()     { return mod._freeBuilds || 0; }

export function getCorpseExplosionRatio() { return mod._corpseExplosionRatio || 0; }
export function ignoreBuildCountStacking() { return !!mod._noBuildStack; }
/** @returns {number} 0~1，移速与攻速按 (1 - ratio) 缩放 */
export function getGlobalMonsterSlowRatio() { return mod._globalMonsterSlow || 0; }
export function hasCoreArmed()            { return (mod._coreArmedDmg || 0) > 0; }
export function getCoreArmedDmg()         { return mod._coreArmedDmg || 0; }
/** 固定 0.1/s，与翻倍无关 */
export function getCoreArmedAspd()        { return 0.1; }

export function setReapKillSupplier(fn) {
  _reapKillSupplier = typeof fn === 'function' ? fn : () => 0;
}

export function getReapDamageMult() {
  const per = mod._reapPerKill || 0;
  if (per <= 0) return 1;
  return 1 + (_reapKillSupplier() || 0) * per;
}

/**
 * 建筑受击：乘在 `damageBuilding` 最终伤害上，1=无减免。
 * 不作用于核心（`damageCore` 单独走 `getCoreDamageTakenMult`）。
 */
export function getBuildingWideDamageFactor() {
  const dr = mod._buildingWideDr || 0;
  if (dr <= 0) return 1;
  return Math.max(0.1, 1 - dr);
}

/** 斩杀线：当前生命比例 ≤ 该值时直接击杀 */
export function getExecuteHpRatio() {
  return BRK45_NUM.executeHpRatio;
}

/** 破甲：满血受击后生命设为 maxHp × 该比例 */
export function getArmorBreakTargetHpRatio() {
  return BRK45_NUM.armorSetRatio;
}

/** 重伤 / 砍倒 的「半血」分界（当前生命 / 最大生命） */
export function getBreakthroughHalfHpRatio() {
  return BRK45_NUM.hpHalfRatio;
}

export function hasBreakthroughExecute()     { return !!mod._brExecute; }
export function hasBreakthroughArmorBreak()  { return !!mod._brArmorBreak; }
export function getBreakthroughLowHpDmgMult()  { return mod._brDmgVsLowHpMult ?? 1; }
export function getBreakthroughHighHpDmgMult() { return mod._brDmgVsHighHpMult ?? 1; }

/** @param {'flamethrower'|undefined} source */
export function getBreakthroughRuinExtraHpFraction(monster, source) {
  if (source === 'flamethrower') return 0;
  const n = mod._brRuinNormal || 0;
  const b = mod._brRuinBoss || 0;
  if (n <= 0 && b <= 0) return 0;
  return monster?.type === 'boss' ? b : n;
}
