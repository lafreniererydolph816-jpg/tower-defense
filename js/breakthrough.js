// ══════════════════════════════════════════════════════
//  核心突破：资源 + 击杀 → 精英试炼 → 五选一全局天赋
// ══════════════════════════════════════════════════════

import { getCoreLevel } from './core.js';
import { canAfford, spend, grantResources, getWallHp, getGold, getWood } from './economy.js';
import { spawnTrialElite, clearTrialElites } from './monsters.js';
import {
  FIRST_BREAKTHROUGH_TALENTS, rollTalentChoices, pickTalent, isBreakthrough45TalentId,
} from './talents.js';
import { upgradeCoreAfterBreakthrough } from './core.js';
import { upgradeWallsHp } from './map.js';

/** 升到下一核心等级所需条件与精英倍率（目标等级 2～10） */
export const BREAKTHROUGH_TABLE = [
  { targetLevel: 2,  gold: 80,   wood: 60,   kills: 30,   eliteMult: 1.0  },
  { targetLevel: 3,  gold: 140,  wood: 100,  kills: 80,   eliteMult: 1.15 },
  { targetLevel: 4,  gold: 220,  wood: 160,  kills: 150,  eliteMult: 1.3  },
  { targetLevel: 5,  gold: 320,  wood: 240,  kills: 260,  eliteMult: 1.45 },
  { targetLevel: 6,  gold: 450,  wood: 340,  kills: 400,  eliteMult: 1.6  },
  { targetLevel: 7,  gold: 600,  wood: 460,  kills: 600,  eliteMult: 1.8  },
  { targetLevel: 8,  gold: 800,  wood: 620,  kills: 850,  eliteMult: 2.0  },
  { targetLevel: 9,  gold: 1050, wood: 800,  kills: 1150, eliteMult: 2.2  },
  { targetLevel: 10, gold: 1350, wood: 1000, kills: 1500, eliteMult: 2.4  },
];

let runKillCount = 0;
/** @type {{ targetLevel: number, refund: {gold:number, wood:number}, eliteLeft: number } | null} */
let trial = null;

/**
 * 元天赋产生的持久状态（仅在 breakthrough.js 内维护，与开局天赋池完全隔离）。
 * - drawSix：后续突破展示 6 个选项（眼界大开）
 * - pickTwoRemaining：还剩几次"可选两个"机会（兼收并蓄，最多 2 次）
 * - doubleNextActive：下一次突破数值翻倍（厚积薄发）
 */
let metaState = { drawSix: false, pickTwoRemaining: 0, doubleNextActive: false };

const META_IDS = new Set(['BRK_META_SIXDRAW', 'BRK_META_DUALPICK', 'BRK_META_DOUBLEVAL']);

let _onNeedTalentUI = null; // (choices, options) => void

export function initBreakthrough({ onNeedTalentUI } = {}) {
  _onNeedTalentUI = onNeedTalentUI || null;
}

export function resetBreakthrough() {
  runKillCount = 0;
  trial        = null;
  metaState    = { drawSix: false, pickTwoRemaining: 0, doubleNextActive: false };
}

export function registerMonsterKill(monster) {
  if (monster?.trialElite) return;
  let w = 1;
  if (monster?.type === 'boss') w = 15;
  else if (monster?.type === 'elite') w = 5;
  runKillCount += w;
}

export function getRunKillCount() {
  return runKillCount;
}

export function isTrialActive() {
  return trial !== null;
}

export function getTrialTargetLevel() {
  return trial?.targetLevel ?? null;
}

/** 下一档突破数据；核心已满级则 null */
export function getNextBreakthroughInfo() {
  const lv = getCoreLevel();
  if (lv >= 10) return null;
  return BREAKTHROUGH_TABLE[lv - 1];
}

export function canStartBreakthrough() {
  if (trial) return false;
  const row = getNextBreakthroughInfo();
  if (!row) return false;
  if (runKillCount < row.kills) return false;
  return canAfford({ gold: row.gold, wood: row.wood });
}

export function startBreakthrough() {
  const row = getNextBreakthroughInfo();
  if (!row || trial) return false;
  if (runKillCount < row.kills) return false;
  if (!canAfford({ gold: row.gold, wood: row.wood })) return false;

  spend({ gold: row.gold, wood: row.wood });
  trial = {
    targetLevel: row.targetLevel,
    refund:      { gold: row.gold, wood: row.wood },
    eliteLeft:   0,
  };

  // 试炼强度：每次突破 HP/ATK 是上次的 3 倍（targetLevel 2 为第 1 次，= 1×）
  // - 数量：2 + floor((targetLevel-2)/2)
  // - 数值：3^(targetLevel-2)
  const eliteCount  = 2 + Math.floor(Math.max(0, row.targetLevel - 2) / 2);
  const boostedMult = Math.pow(3, row.targetLevel - 2);

  trial.eliteLeft = eliteCount;
  spawnTrialElite(boostedMult, eliteCount);
  return true;
}

/** 试炼精英抵达核心：退还资源，取消试炼 */
export function abortTrialRefund() {
  if (!trial) return;
  grantResources(trial.refund);
  clearTrialElites();
  trial = null;
}

/**
 * 试炼精英被击杀 → 推送天赋选择 UI
 *
 * 第 1 次突破（核心 Lv1）：固定展示 3 个元天赋，maxPick=1
 * 后续突破：从 BREAKTHROUGH_TALENT_POOL 抽取（drawSix?6:4）个，
 *   若 doubleNextActive 则在选择时应用 ×2 倍率；
 *   若池为空则直接升级（向后兼容）。
 */
export function onTrialEliteKilled() {
  if (!trial) return;
  trial.eliteLeft = Math.max(0, (trial.eliteLeft ?? 1) - 1);
  if (trial.eliteLeft > 0) return;

  if (getCoreLevel() === 1) {
    // 第一次突破：固定元天赋
    _onNeedTalentUI?.(FIRST_BREAKTHROUGH_TALENTS, { maxPick: 1 });
    return;
  }

  // 后续突破：从突破天赋池抽取
  const drawCount = metaState.drawSix ? 6 : 4;
  const choices   = rollTalentChoices(drawCount, trial.targetLevel);

  if (choices.length === 0) {
    upgradeCoreAfterBreakthrough();
    upgradeWallsHp(getWallHp());
    clearTrialElites();
    trial = null;
    return;
  }

  // 兼收并蓄：仅对「升至核心 Lv2、Lv3」的两次突破生效；Lv4 起固定单选
  const allowDualPick =
    metaState.pickTwoRemaining > 0 &&
    trial.targetLevel >= 2 &&
    trial.targetLevel <= 3;
  const maxPick = allowDualPick ? 2 : 1;
  _onNeedTalentUI?.(choices, { maxPick });
}

/**
 * 玩家完成天赋选择后调用（替代原 confirmTalentChoice）。
 * @param {string[]} ids 选定的天赋 id 列表（maxPick=1 时长度为 1，maxPick=2 时最多 2 个）
 */
export function confirmBreakthroughSelection(ids) {
  if (!trial) return false;

  const isMetaBreakthrough = ids.every(id => META_IDS.has(id));
  // 厚积薄发：仅对升至 Lv2/Lv3 的突破天赋翻倍；Lv4/Lv5 池天赋恒为 mult=1
  const mult = !isMetaBreakthrough && metaState.doubleNextActive ? 2 : 1;

  let doubleValActuallyUsed = false;
  for (const id of ids) {
    if (META_IDS.has(id)) {
      if (id === 'BRK_META_SIXDRAW')   metaState.drawSix = true;
      if (id === 'BRK_META_DUALPICK')  metaState.pickTwoRemaining = 2;
      if (id === 'BRK_META_DOUBLEVAL') metaState.doubleNextActive = true;
    } else {
      const pickMult = mult === 2 && !isBreakthrough45TalentId(id) ? 2 : 1;
      const result = pickTalent(id, pickMult, { gold: getGold(), wood: getWood() });
      if (pickMult === 2) doubleValActuallyUsed = true;
      if (typeof result === 'object' && result?.instantGold != null) {
        grantResources({ gold: result.instantGold, wood: result.instantWood });
      }
    }
  }

  if (doubleValActuallyUsed) metaState.doubleNextActive = false;

  // 消耗一次「兼收并蓄」机会：仅在完成「升至 Lv2 或 Lv3」的突破时计数（Lv4 起双选关闭，也不扣次数）
  const tl = trial.targetLevel;
  if (!isMetaBreakthrough && metaState.pickTwoRemaining > 0 && tl >= 2 && tl <= 3) {
    metaState.pickTwoRemaining = Math.max(0, metaState.pickTwoRemaining - 1);
  }

  upgradeCoreAfterBreakthrough();
  upgradeWallsHp(getWallHp());
  clearTrialElites();
  trial = null;
  return true;
}
