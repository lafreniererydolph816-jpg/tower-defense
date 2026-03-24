// ══════════════════════════════════════════════════════
//  核心建筑：等级 1～10、血量随等级与天赋成长
// ══════════════════════════════════════════════════════

import { getCoreDamageTakenMult, getCoreHpBonusRatio } from './talents.js';

const CORE_HP_BASE   = 1000;
const CORE_HP_PER_LV = 0.055; // 每级约 +5.5% 最大生命（相对 Lv1）

let coreLevel = 1;
let coreHp    = CORE_HP_BASE;

export function getCoreLevel() {
  return coreLevel;
}

export function getCoreHp() {
  return coreHp;
}

export function getCoreMaxHp() {
  const base = Math.floor(CORE_HP_BASE * (1 + CORE_HP_PER_LV * (coreLevel - 1)));
  return Math.floor(base * (1 + getCoreHpBonusRatio()));
}

/**
 * 对核心建筑造成伤害（不走 `damageBuilding`；不受突破天赋「城墙」全建筑减伤影响）。
 * @returns {boolean} 是否被摧毁（HP 归零）
 */
export function damageCore(amount) {
  const mult = getCoreDamageTakenMult();
  coreHp = Math.max(0, coreHp - amount * mult);
  return coreHp <= 0;
}

export function resetCore() {
  coreLevel = 1;
  coreHp    = getCoreMaxHp();
}

/** 突破成功后：等级 +1 并回满血 */
export function upgradeCoreAfterBreakthrough() {
  if (coreLevel >= 10) return;
  coreLevel++;
  coreHp = getCoreMaxHp();
}
