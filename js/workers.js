import { COLS, ROWS, CELL } from './config.js';
import { getBuilding } from './map.js';

// ══════════════════════════════════════════════════════
//  工人系统
//  每个工人小屋实例对应一名工人，在以小屋为中心 ±REPAIR_RANGE
//  格的方形区域内自动寻找并修复血量最低的建筑。
//  玩家可通过"强制修理模式"手动指定工人目标。
// ══════════════════════════════════════════════════════

export const REPAIR_RANGE    = 3;         // 工作范围：小屋格子 ±N 格（方形）
const        WORKER_SPEED   = 1.5;        // 移动速度（格/秒）
const        ARRIVE_DIST    = CELL * 0.40; // 到达阈值（像素）
const        SWITCH_THRESH  = 0.90;       // 当前目标修到此比例后才允许换目标

const workers = [];
let _getRepairRate = () => 20;

/** 强制修理待选状态 */
let _pendingForce = null;  // { hutCol, hutRow, instanceIdx } | null

// ── 初始化 ────────────────────────────────────────────

export function initWorkers({ getRepairRate } = {}) {
  if (getRepairRate) _getRepairRate = getRepairRate;
}

// ── 工人生命周期 ──────────────────────────────────────

export function getWorkers() { return workers; }

export function clearWorkers() { workers.length = 0; }

export function spawnWorker(hutCol, hutRow, instanceIdx) {
  workers.push({
    hutCol, hutRow, instanceIdx,
    x:            (hutCol + 0.5) * CELL,
    y:            (hutRow + 0.5) * CELL,
    state:        'idle',  // 'idle' | 'moving' | 'repairing'
    target:       null,    // { col, row } 当前目标（移动/修理中）
    lockedTarget: null,    // { col, row } 已锁定、修到90%前不换
    forcedTarget: null,    // { col, row } 玩家强制指派目标
  });
}

export function despawnWorker(hutCol, hutRow, instanceIdx) {
  const i = workers.findIndex(
    w => w.hutCol === hutCol && w.hutRow === hutRow && w.instanceIdx === instanceIdx
  );
  if (i !== -1) workers.splice(i, 1);
}

export function despawnWorkersAtCell(hutCol, hutRow) {
  for (let i = workers.length - 1; i >= 0; i--) {
    if (workers[i].hutCol === hutCol && workers[i].hutRow === hutRow)
      workers.splice(i, 1);
  }
}

export function getWorkerForHutInstance(hutCol, hutRow, instanceIdx) {
  return workers.find(
    w => w.hutCol === hutCol && w.hutRow === hutRow && w.instanceIdx === instanceIdx
  ) ?? null;
}

// ── 每帧更新 ──────────────────────────────────────────

export function updateWorkers(dt) {
  for (let i = workers.length - 1; i >= 0; i--) {
    const w    = workers[i];
    const cell = getBuilding(w.hutCol, w.hutRow);
    // 如果小屋被摧毁或实例不存在，自动移除工人
    if (!cell || cell.type !== 'worker_hut' || w.instanceIdx >= cell.instances.length) {
      workers.splice(i, 1);
      continue;
    }
    _tickWorker(w, dt);
  }
}

function _tickWorker(w, dt) {
  // ── 1. 确定本次目标 ─────────────────────────────────

  if (w.forcedTarget) {
    // 玩家强制指派：忽略锁定逻辑，直接以强制目标为准
    w.lockedTarget = w.forcedTarget;
  } else {
    // 检查锁定目标是否已修到 90%，或目标已消失
    if (w.lockedTarget) {
      const lc = getBuilding(w.lockedTarget.col, w.lockedTarget.row);
      if (!lc) {
        w.lockedTarget = null;          // 建筑被摧毁，解锁
      } else {
        const hp    = lc.instances.reduce((s, x) => s + x.hp,    0);
        const maxHp = lc.instances.reduce((s, x) => s + x.maxHp, 0);
        // 关键：避免“移动中反复换目标”造成抽搐。
        // 只有当工人已经到达并处于修理状态时，才允许依据阈值解锁。
        // 移动中保持当前 lockedTarget，等落地后再评估是否需要换目标。
        if (w.state === 'repairing' && maxHp > 0 && hp / maxHp >= SWITCH_THRESH) {
          w.lockedTarget = null;        // 已修到阈值，解锁，重新选
        }
      }
    }

    // 没有锁定目标时，重新选最低血量建筑并锁定
    if (!w.lockedTarget) {
      w.lockedTarget = _findBestTarget(w);
    }
  }

  const target = w.lockedTarget;

  // ── 2. 无目标 → 待机 ────────────────────────────────
  if (!target) {
    w.state  = 'idle';
    w.target = null;
    return;
  }

  // ── 3. 验证目标仍需要修复 ────────────────────────────
  const tCell = getBuilding(target.col, target.row);
  if (!tCell) {
    w.lockedTarget = null;
    if (w.forcedTarget) w.forcedTarget = null;
    w.state  = 'idle';
    w.target = null;
    return;
  }
  const hp    = tCell.instances.reduce((s, x) => s + x.hp,    0);
  const maxHp = tCell.instances.reduce((s, x) => s + x.maxHp, 0);
  if (maxHp <= 0 || hp >= maxHp) {
    // 已满血（强制目标完成时也清除）
    w.lockedTarget = null;
    if (w.forcedTarget) w.forcedTarget = null;
    w.state  = 'idle';
    w.target = null;
    return;
  }

  // ── 4. 移向目标 / 修理 ──────────────────────────────
  w.target    = target;
  const tx    = (target.col + 0.5) * CELL;
  const ty    = (target.row + 0.5) * CELL;
  const dist  = Math.hypot(tx - w.x, ty - w.y);

  if (dist > ARRIVE_DIST) {
    w.state    = 'moving';
    const step = WORKER_SPEED * CELL * dt;
    if (dist <= step) {
      w.x = tx; w.y = ty;
    } else {
      w.x += (tx - w.x) / dist * step;
      w.y += (ty - w.y) / dist * step;
    }
  } else {
    w.state = 'repairing';
    _healCell(target.col, target.row, _getRepairRate() * dt);
  }
}

function _healCell(col, row, amount) {
  const cell = getBuilding(col, row);
  if (!cell) return;
  let rem = amount;
  for (const inst of cell.instances) {
    if (rem <= 0) break;
    const deficit = inst.maxHp - inst.hp;
    if (deficit > 0) {
      const heal  = Math.min(deficit, rem);
      inst.hp     = Math.min(inst.maxHp, inst.hp + heal);
      rem        -= heal;
    }
  }
}

function _findBestTarget(w) {
  let best      = null;
  let bestRatio = 1.0;
  for (let dr = -REPAIR_RANGE; dr <= REPAIR_RANGE; dr++) {
    for (let dc = -REPAIR_RANGE; dc <= REPAIR_RANGE; dc++) {
      const c = w.hutCol + dc;
      const r = w.hutRow + dr;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      const cell = getBuilding(c, r);
      if (!cell) continue;
      const hp    = cell.instances.reduce((s, x) => s + x.hp,    0);
      const maxHp = cell.instances.reduce((s, x) => s + x.maxHp, 0);
      if (maxHp <= 0 || hp >= maxHp) continue;
      const ratio = hp / maxHp;
      if (ratio < bestRatio) { bestRatio = ratio; best = { col: c, row: r }; }
    }
  }
  return best;
}

// ── 强制修理模式 ──────────────────────────────────────

export function enterForceRepairMode(hutCol, hutRow, instanceIdx) {
  _pendingForce = { hutCol, hutRow, instanceIdx };
}

export function cancelForceRepairMode() {
  _pendingForce = null;
}

export function isForceRepairMode() {
  return _pendingForce !== null;
}

export function getPendingForce() {
  return _pendingForce;
}

/**
 * 尝试将点击的格子设为指定工人的强制目标。
 * @returns {boolean} 已消费本次点击
 */
export function tryForceRepairTarget(col, row) {
  if (!_pendingForce) return false;
  const { hutCol, hutRow, instanceIdx } = _pendingForce;
  _pendingForce = null;

  const inRange = Math.abs(col - hutCol) <= REPAIR_RANGE &&
                  Math.abs(row - hutRow) <= REPAIR_RANGE;
  if (inRange && getBuilding(col, row)) {
    const w = workers.find(
      x => x.hutCol === hutCol && x.hutRow === hutRow && x.instanceIdx === instanceIdx
    );
    if (w) w.forcedTarget = { col, row };
  }
  return true;
}
