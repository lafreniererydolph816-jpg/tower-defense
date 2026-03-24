import { COLS, ROWS } from './config.js';
import { getBuilding, isObstacle } from './map.js';

// ══════════════════════════════════════════════════════
//  常量
// ══════════════════════════════════════════════════════
const SQRT2      = Math.SQRT2;
const WALL_COST  = 12;   // 穿越一格围墙的额外代价（空地 = 0 额外代价）

// 8方向：[列偏移, 行偏移, 移动基础代价]
const DIRS = [
  [ 0,  1, 1],      [ 0, -1, 1],      [ 1,  0, 1],      [-1,  0, 1],      // 四向直线
  [ 1,  1, SQRT2],  [ 1, -1, SQRT2],  [-1,  1, SQRT2],  [-1, -1, SQRT2],  // 四向斜线
];

// ── 辅助函数 ──────────────────────────────────────────

/**
 * 返回格子的额外代价（空地 = 0，围墙 = WALL_COST）。
 * 其他建筑不阻挡寻路，怪物直接攻击它们。
 */
function _wallPenalty(col, row) {
  const b = getBuilding(col, row);
  return b?.type === 'wall' ? WALL_COST : 0;
}

/**
 * 斜向移动切角检测：
 * 若左右两侧的直线相邻格任意一格是围墙或障碍物，则禁止此对角线移动，
 * 防止怪物从夹角缝隙穿过。
 */
function _diagonalAllowed(col, row, dc, dr) {
  const cH = col + dc, rH = row;
  const cV = col,      rV = row + dr;
  if (isObstacle(cH, rH) || isObstacle(cV, rV)) return false;
  const bH = getBuilding(cH, rH);
  const bV = getBuilding(cV, rV);
  return !(bH?.type === 'wall') && !(bV?.type === 'wall');
}

// ── 核心寻路 ──────────────────────────────────────────

/**
 * 8方向 Dijkstra。
 *
 * 代价组成：
 *   本次移动代价 = 方向基础代价（1 或 √2）
 *                + 目标格的围墙惩罚（0 或 WALL_COST）
 *                + 目标格的随机噪声（0 ~ noiseFactor，普通怪物用）
 *
 * @param {number} noiseFactor   0 = 无噪声（Boss 走最优路线）；
 *                               >0 = 随机化（普通怪物各走不同路线）
 */
function _dijkstra8(startCol, startRow, targetCol, targetRow, noiseFactor) {
  if (startCol === targetCol && startRow === targetRow) return [];

  const startKey = `${startCol},${startRow}`;
  const dist     = new Map([[startKey, 0]]);
  const parent   = new Map([[startKey, null]]);
  const queue    = [{ col: startCol, row: startRow, cost: 0 }];

  // 每格噪声在本次调用内固定，保证路径一致性
  const noise  = new Map();
  const getNoise = (c, r) => {
    if (!noiseFactor) return 0;
    const k = `${c},${r}`;
    if (!noise.has(k)) noise.set(k, Math.random() * noiseFactor);
    return noise.get(k);
  };

  while (queue.length > 0) {
    // 取当前代价最小的节点（30×30 地图用线性扫描足够快）
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[minIdx].cost) minIdx = i;
    }
    const cur    = queue.splice(minIdx, 1)[0];
    const curKey = `${cur.col},${cur.row}`;

    if (cur.cost > (dist.get(curKey) ?? Infinity)) continue;
    if (cur.col === targetCol && cur.row === targetRow) {
      return _reconstruct(parent, startKey, curKey);
    }

    for (const [dc, dr, moveCost] of DIRS) {
      const nc = cur.col + dc;
      const nr = cur.row + dr;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      if (isObstacle(nc, nr)) continue;  // 天然障碍完全不可通行

      // 斜向移动：两侧必须都不是围墙/障碍
      if (dc !== 0 && dr !== 0 && !_diagonalAllowed(cur.col, cur.row, dc, dr)) continue;

      const key     = `${nc},${nr}`;
      const newCost = cur.cost + moveCost + _wallPenalty(nc, nr) + getNoise(nc, nr);

      if (newCost < (dist.get(key) ?? Infinity)) {
        dist.set(key, newCost);
        parent.set(key, curKey);
        queue.push({ col: nc, row: nr, cost: newCost });
      }
    }
  }
  return [];
}

// ── 公开 API ──────────────────────────────────────────

/**
 * Boss 用：8方向最优路径，围墙高代价，无随机噪声。
 */
export function findPath(startCol, startRow, targetCol, targetRow) {
  return _dijkstra8(startCol, startRow, targetCol, targetRow, 0);
}

/**
 * 普通怪物用：8方向带随机噪声路径，每只怪走出各不相同的路线。
 * @param {number} noiseFactor 噪声强度（默认 1.8）
 */
export function findPathRandom(startCol, startRow, targetCol, targetRow, noiseFactor = 1.8) {
  return _dijkstra8(startCol, startRow, targetCol, targetRow, noiseFactor);
}

// ── 路径重建 ──────────────────────────────────────────

function _reconstruct(parent, startKey, endKey) {
  const path = [];
  let key = endKey;
  while (key !== startKey) {
    const [c, r] = key.split(',').map(Number);
    path.unshift({ col: c, row: r });
    key = parent.get(key);
  }
  return path;
}
