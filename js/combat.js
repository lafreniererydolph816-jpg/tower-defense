import { COLS, ROWS, CELL, CORE_COL, CORE_ROW } from './config.js';
import { getBuilding } from './map.js';
import { BUILDINGS } from './buildings.js';
import { getMonsters, damageMonster } from './monsters.js';
import { fireProjectile, fireHeavyBolt, addFlameConeEffect } from './projectiles.js';
import { triggerTowerFlash } from './fx.js';
import { getTowerUpgradeDmgMult, getTowerUpgradeAspdMult } from './economy.js';
import {
  getTowerDmgMult, getTowerAspdMult, getCritChance, getCritMult,
  getEliteBossDmgMult, getTowerRangeBonus, getCannonDmgBonus,
  hasCoreArmed, getCoreArmedDmg, getCoreArmedAspd,
} from './talents.js';

// ══════════════════════════════════════════════════════
//  每种攻击建筑的目标优先级配置
// ══════════════════════════════════════════════════════
const priority = {
  arrow_tower:  'normal',
  cannon_tower: 'normal',
};

const BUCKET_COUNT  = COLS * ROWS;
const monsterBuckets = Array.from({ length: BUCKET_COUNT }, () => []);
const usedBucketIdx = [];

export function getBuildingPriority(type)         { return priority[type] || 'normal'; }
export function setBuildingPriority(type, prio)   { priority[type] = prio; }

// ── 格子优先级 ─────────────────────────────────────────
const cellPriorityMap = new Map();

function _cellKey(col, row) { return `${col},${row}`; }

export function setCellAttackPriority(col, row, prio) { cellPriorityMap.set(_cellKey(col, row), prio); }
export function clearCellAttackPriority(col, row)     { cellPriorityMap.delete(_cellKey(col, row)); }
export function clearAllCellAttackPriority()          { cellPriorityMap.clear(); }
export function getCellAttackPriority(col, row)       { return cellPriorityMap.get(_cellKey(col, row)) ?? null; }

// ══════════════════════════════════════════════════════
//  单元格进化
// ══════════════════════════════════════════════════════
const cellEvolutionMap = new Map();

function _evoKey(col, row, type) { return `${col},${row},${type}`; }

export function getCellAttackEvolution(col, row, type) {
  return cellEvolutionMap.get(_evoKey(col, row, type)) ?? null;
}
export function getCellAttackEvolutionStage(col, row, type, stageIdx) {
  const evo = getCellAttackEvolution(col, row, type);
  if (!evo) return null;
  if (stageIdx === 1) return evo.stage1 ?? null;
  if (stageIdx === 2) return evo.stage2 ?? null;
  if (stageIdx === 3) return evo.stage3 ?? null;
  return null;
}
export function setCellAttackEvolutionStage(col, row, type, stageIdx, optionId) {
  const key = _evoKey(col, row, type);
  const cur = cellEvolutionMap.get(key) ?? { stage1: null, stage2: null, stage3: null };
  if (stageIdx === 1) cur.stage1 = optionId;
  else if (stageIdx === 2) cur.stage2 = optionId;
  else if (stageIdx === 3) cur.stage3 = optionId;
  cellEvolutionMap.set(key, cur);
}
export function clearCellAttackEvolution(col, row, type) {
  cellEvolutionMap.delete(_evoKey(col, row, type));
  cellRapidBonusMap.delete(_cellKey(col, row));
}
export function clearAllCellAttackEvolution() {
  cellEvolutionMap.clear();
  cellRapidBonusMap.clear();
}

// ══════════════════════════════════════════════════════
//  箭塔进化：增强连弩累积增伤
// ══════════════════════════════════════════════════════
const cellRapidBonusMap = new Map();

export function getRapidBonus(col, row) {
  const hits = cellRapidBonusMap.get(_cellKey(col, row)) ?? 0;
  return Math.min(hits * 0.02, 1.0);
}
function _incRapidBonus(col, row) {
  const key = _cellKey(col, row);
  const cur = cellRapidBonusMap.get(key) ?? 0;
  if (cur < 50) cellRapidBonusMap.set(key, cur + 1);
}

// ── 辅助 ──────────────────────────────────────────────
function _isBossLike(m) { return m.type === 'boss' || m.type === 'elite'; }

function _insertIntoTop(topArr, m, d2, limit) {
  const entry = { m, d2 };
  let i = 0;
  while (i < topArr.length && topArr[i].d2 <= d2) i++;
  topArr.splice(i, 0, entry);
  if (topArr.length > limit) topArr.length = limit;
}

// ── 每帧更新所有建筑的攻击 ────────────────────────────

export function updateBuildingAttacks(dt) {
  for (let i = 0; i < usedBucketIdx.length; i++) monsterBuckets[usedBucketIdx[i]].length = 0;
  usedBucketIdx.length = 0;

  let aliveCount = 0;
  for (const m of getMonsters()) {
    if (m.dead || m.reachedCore) continue;
    aliveCount++;
    const c   = Math.max(0, Math.min(COLS - 1, m.col ?? 0));
    const r   = Math.max(0, Math.min(ROWS - 1, m.row ?? 0));
    const idx = r * COLS + c;
    if (monsterBuckets[idx].length === 0) usedBucketIdx.push(idx);
    monsterBuckets[idx].push(m);
  }
  if (!aliveCount) return;

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const b = getBuilding(col, row);
      if (!b) continue;
      const cfg = BUILDINGS[b.type];
      if (!cfg || !cfg.attackPower || !cfg.attackRange) continue;

      let anyReady = false;
      for (let i = 0; i < b.instances.length; i++) {
        const inst = b.instances[i];
        inst.attackTimer = (inst.attackTimer ?? 0) - dt;
        if (inst.attackTimer <= 0) anyReady = true;
      }

      const range = cfg.attackRange + (b.type === 'arrow_tower' ? getTowerRangeBonus() : 0);
      if (!anyReady) continue;

      const cellPrio = getCellAttackPriority(col, row);
      const prio     = cellPrio || priority[b.type] || 'normal';

      let evo = null;
      if (b.type === 'arrow_tower' || b.type === 'cannon_tower') {
        evo = getCellAttackEvolution(col, row, b.type);
      }

      // ══════════════════════════════════════════════
      //  箭塔：Lv15 三选一进化
      // ══════════════════════════════════════════════
      if (b.type === 'arrow_tower') {
        const arrowEvo = evo?.stage1 ?? null;

        if (arrowEvo === 'heavy_bolt') {
          const primaryTarget = _findTarget(col, row, range, prio);
          if (!primaryTarget) continue;
          let heavyBoltFired = false;
          for (let i = 0; i < b.instances.length; i++) {
            const inst = b.instances[i];
            if (inst.attackTimer > 0) continue;
            // 重型弩箭攻速为基础箭塔的一半（计时器 ×2）
            inst.attackTimer = 2 / (cfg.attackSpeed * getTowerAspdMult() * getTowerUpgradeAspdMult(b.type));
            let baseDmg = cfg.attackPower * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type);
            if (Math.random() < getCritChance()) baseDmg *= getCritMult();
            const qx = (col + (i % 2 === 0 ? 0.25 : 0.75)) * CELL;
            const qy = (row + (i < 2 ? 0.25 : 0.75)) * CELL;
            const ddx = primaryTarget.x - qx, ddy = primaryTarget.y - qy;
            const d = Math.hypot(ddx, ddy) || 1;
            fireHeavyBolt(qx, qy, ddx / d, ddy / d, Math.max(1, Math.round(baseDmg)), range * CELL);
            heavyBoltFired = true;
          }
          if (heavyBoltFired) triggerTowerFlash(col, row, 0.14, '#74c0fc');
          continue;
        }

        let effectiveRange = range;
        let finalK         = 1;
        let dmgMult        = 1;
        let atkSpdOverride = null;

        if (arrowEvo === 'rapid_repeater') {
          atkSpdOverride = 5;
          dmgMult = 1 + getRapidBonus(col, row);
        } else if (arrowEvo === 'scatter_tower') {
          effectiveRange = range * 1.5;
          finalK         = 5;
          dmgMult        = 0.5;
        }

        const arrowTargets = _findTopTargets(col, row, effectiveRange, prio, finalK);
        if (!arrowTargets || !arrowTargets.length) continue;

        for (let i = 0; i < b.instances.length; i++) {
          const inst = b.instances[i];
          if (inst.attackTimer > 0) continue;
          inst.attackTimer = atkSpdOverride != null
            ? 1 / atkSpdOverride
            : 1 / (cfg.attackSpeed * getTowerAspdMult() * getTowerUpgradeAspdMult(b.type));
          let baseDmg = cfg.attackPower * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type) * dmgMult;
          if (Math.random() < getCritChance()) baseDmg *= getCritMult();
          const qx = (col + (i % 2 === 0 ? 0.25 : 0.75)) * CELL;
          const qy = (row + (i < 2 ? 0.25 : 0.75)) * CELL;
          const cb = arrowEvo === 'rapid_repeater' ? () => _incRapidBonus(col, row) : null;
          let arrowFired = false;
          for (let t = 0; t < arrowTargets.length; t++) {
            const target     = arrowTargets[t];
            const isBossLike = _isBossLike(target);
            let dmg = baseDmg;
            if (isBossLike) dmg *= getEliteBossDmgMult();
            fireProjectile(b.type, col, row, target, Math.max(1, Math.round(dmg)), qx, qy, cb);
            arrowFired = true;
          }
          if (arrowFired) triggerTowerFlash(col, row, 0.12, '#ae3ec9');
        }
        continue;
      }

      // ══════════════════════════════════════════════
      //  炮塔：Lv15 三选一进化
      // ══════════════════════════════════════════════
      if (b.type === 'cannon_tower') {
        const cannonEvo = evo?.stage1 ?? null;

        // ─ 重型炮台：大溅射（1.5格），伤害减半 ────────
        if (cannonEvo === 'heavy_cannon') {
          const primaryTarget = _findTarget(col, row, range, prio);
          if (!primaryTarget) continue;
          let heavyCannonFired = false;
          for (let i = 0; i < b.instances.length; i++) {
            const inst = b.instances[i];
            if (inst.attackTimer > 0) continue;
            inst.attackTimer = 1 / (cfg.attackSpeed * getTowerAspdMult() * getTowerUpgradeAspdMult(b.type));
            let baseDmg = cfg.attackPower * (1 + getCannonDmgBonus()) * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type) * 0.5;
            if (Math.random() < getCritChance()) baseDmg *= getCritMult();
            const qx = (col + (i % 2 === 0 ? 0.25 : 0.75)) * CELL;
            const qy = (row + (i < 2 ? 0.25 : 0.75)) * CELL;
            fireProjectile('heavy_cannon', col, row, primaryTarget, Math.max(1, Math.round(baseDmg)), qx, qy);
            heavyCannonFired = true;
          }
          if (heavyCannonFired) triggerTowerFlash(col, row, 0.22, '#74c0fc');
          continue;
        }

        // ─ 喷火器：每 0.1s 对 60° 扇形持续造成伤害 ──
        if (cannonEvo === 'flamethrower') {
          const FLAME_TICK = 0.1;
          const primaryTarget = _findTarget(col, row, range, prio);
          if (!primaryTarget) continue;

          const cx        = (col + 0.5) * CELL;
          const cy        = (row + 0.5) * CELL;
          const tgtAngle  = Math.atan2(primaryTarget.y - cy, primaryTarget.x - cx);
          const rangePx   = range * CELL;
          const rangePx2  = rangePx * rangePx;
          const halfAngle = Math.PI / 6; // 30°

          for (let i = 0; i < b.instances.length; i++) {
            const inst = b.instances[i];
            if (inst.attackTimer > 0) continue;
            inst.attackTimer = FLAME_TICK;

            const tickDmg = cfg.attackPower * (1 + getCannonDmgBonus()) * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type) / 25;

            for (const m of getMonsters()) {
              if (m.dead || m.reachedCore) continue;
              const dx = m.x - cx, dy = m.y - cy;
              if (dx * dx + dy * dy > rangePx2) continue;
              let diff = Math.atan2(dy, dx) - tgtAngle;
              // 归一化到 [-π, π]
              while (diff >  Math.PI) diff -= 2 * Math.PI;
              while (diff < -Math.PI) diff += 2 * Math.PI;
              if (Math.abs(diff) <= halfAngle) {
                damageMonster(m, Math.max(1, Math.round(tickDmg)), {
                  source: 'flamethrower',
                  showBuildingDamage: true,
                });
              }
            }
            addFlameConeEffect(cx, cy, tgtAngle, rangePx);
            triggerTowerFlash(col, row, 0.08, '#ff7700');
          }
          continue;
        }

        // ─ 高爆弹：伤害×2，攻速 0.2/s，boss/elite×1.5 ─
        if (cannonEvo === 'high_explosive') {
          const primaryTarget = _findTarget(col, row, range, prio);
          if (!primaryTarget) continue;
          let heFired = false;
          for (let i = 0; i < b.instances.length; i++) {
            const inst = b.instances[i];
            if (inst.attackTimer > 0) continue;
            inst.attackTimer = 1 / 0.2; // 固定 0.2/s
            let baseDmg = cfg.attackPower * (1 + getCannonDmgBonus()) * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type) * 2;
            if (Math.random() < getCritChance()) baseDmg *= getCritMult();
            const qx = (col + (i % 2 === 0 ? 0.25 : 0.75)) * CELL;
            const qy = (row + (i < 2 ? 0.25 : 0.75)) * CELL;
            fireProjectile('high_explosive', col, row, primaryTarget, Math.max(1, Math.round(baseDmg)), qx, qy, null, 1.5);
            heFired = true;
          }
          if (heFired) triggerTowerFlash(col, row, 0.28, '#ffd43b');
          continue;
        }

        // ─ 无进化：普通炮弹 ────────────────────────
        const targets = _findTopTargets(col, row, range, prio, 1);
        if (!targets || !targets.length) continue;

        let cannonFired = false;
        for (let i = 0; i < b.instances.length; i++) {
          const inst = b.instances[i];
          if (inst.attackTimer > 0) continue;
          inst.attackTimer = 1 / (cfg.attackSpeed * getTowerAspdMult() * getTowerUpgradeAspdMult(b.type));
          let baseDmg = cfg.attackPower * (1 + getCannonDmgBonus()) * getTowerDmgMult() * getTowerUpgradeDmgMult(b.type);
          if (Math.random() < getCritChance()) baseDmg *= getCritMult();
          const qx = (col + (i % 2 === 0 ? 0.25 : 0.75)) * CELL;
          const qy = (row + (i < 2 ? 0.25 : 0.75)) * CELL;
          const isBossLike = _isBossLike(targets[0]);
          let dmg = baseDmg;
          if (isBossLike) dmg *= getEliteBossDmgMult();
          fireProjectile('cannon_tower', col, row, targets[0], Math.max(1, Math.round(dmg)), qx, qy);
          cannonFired = true;
        }
        if (cannonFired) triggerTowerFlash(col, row, 0.20, '#fd7e14');
        continue;
      }
    }
  }
}

// ── 核心武装天赋 ────────────────────────────────────────
let _coreArmedTimer = 0;

/** 核心对射程内怪物攻击，命中时对目标周围 1 格溅射同等伤害 */
export function updateCoreArmedAttack(dt) {
  if (!hasCoreArmed()) return;
  _coreArmedTimer -= dt;
  if (_coreArmedTimer > 0) return;
  const aspd = getCoreArmedAspd();
  _coreArmedTimer = 1 / aspd;

  const cx = (CORE_COL + 0.5) * CELL;
  const cy = (CORE_ROW + 0.5) * CELL;
  const rangePx = 10 * CELL;
  const r2 = rangePx * rangePx;

  let best = null;
  let bestD2 = Infinity;
  for (const m of getMonsters()) {
    if (m.dead || m.reachedCore) continue;
    const dx = m.x - cx;
    const dy = m.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r2 && d2 < bestD2) {
      best = m;
      bestD2 = d2;
    }
  }
  if (!best) return;

  const dmg = Math.max(1, Math.round(getCoreArmedDmg()));
  damageMonster(best, dmg, { showBuildingDamage: true });

  const tcx = best.x / CELL;
  const tcy = best.y / CELL;
  for (const m of getMonsters()) {
    if (m.dead || m.reachedCore || m === best) continue;
    const mx = m.x / CELL;
    const my = m.y / CELL;
    if ((mx - tcx) ** 2 + (my - tcy) ** 2 > 1.0001) continue;
    damageMonster(m, dmg, { showBuildingDamage: true });
  }
}

// ── 目标选取 ──────────────────────────────────────────

function _findTarget(col, row, range, prio) {
  const cx = col + 0.5, cy = row + 0.5;
  const r2 = range * range;
  const invCell = 1 / CELL;

  let bestAny = null, bestBoss = null, bestNorm = null;
  let bestAnyD2 = Infinity, bestBossD2 = Infinity, bestNormD2 = Infinity;

  const minC = Math.max(0, Math.floor(cx - range) - 1);
  const maxC = Math.min(COLS - 1, Math.ceil(cx + range));
  const minR = Math.max(0, Math.floor(cy - range) - 1);
  const maxR = Math.min(ROWS - 1, Math.ceil(cy + range));

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const arr = monsterBuckets[r * COLS + c];
      for (let i = 0; i < arr.length; i++) {
        const m  = arr[i];
        const dx = m.x * invCell - cx, dy = m.y * invCell - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        if (d2 < bestAnyD2)  { bestAny  = m; bestAnyD2  = d2; }
        const bl = m.type === 'boss' || m.type === 'elite';
        if (bl  && d2 < bestBossD2) { bestBoss = m; bestBossD2 = d2; }
        if (!bl && m.type === 'normal' && d2 < bestNormD2) { bestNorm = m; bestNormD2 = d2; }
      }
    }
  }

  if (prio === 'boss') return bestBoss || bestAny;
  return bestNorm || bestAny;
}

function _findTopTargets(col, row, range, prio, limit) {
  const cx = col + 0.5, cy = row + 0.5;
  const r2 = range * range;
  const invCell = 1 / CELL;
  const topN = Math.max(1, Math.floor(limit || 1));

  let bestAny = [], bestBoss = [], bestNorm = [];

  const minC = Math.max(0, Math.floor(cx - range) - 1);
  const maxC = Math.min(COLS - 1, Math.ceil(cx + range));
  const minR = Math.max(0, Math.floor(cy - range) - 1);
  const maxR = Math.min(ROWS - 1, Math.ceil(cy + range));

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const arr = monsterBuckets[r * COLS + c];
      for (let i = 0; i < arr.length; i++) {
        const m  = arr[i];
        const dx = m.x * invCell - cx, dy = m.y * invCell - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        _insertIntoTop(bestAny, m, d2, topN);
        const bl = _isBossLike(m);
        if (bl)                    _insertIntoTop(bestBoss, m, d2, topN);
        else if (m.type==='normal') _insertIntoTop(bestNorm, m, d2, topN);
      }
    }
  }

  if (prio === 'boss') {
    const picked = bestBoss.length ? bestBoss : bestAny;
    return picked.map(e => e.m);
  }
  const picked = bestNorm.length ? bestNorm : bestAny;
  return picked.map(e => e.m);
}
