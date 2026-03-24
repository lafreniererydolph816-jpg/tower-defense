import { COLS, ROWS, CELL } from './config.js';
import { getBuilding, isObstacle } from './map.js';
import { findPath, findPathRandom } from './pathfinding.js';

// ══════════════════════════════════════════════════════
//  NavMesh — 格子寻路 + 路径平滑（String Pulling）
//
//  原理：
//   1. 用 8 方向 Dijkstra 找到格子路径（围墙高代价，自动绕缺口）
//   2. 将格子路径转换为像素中心点序列
//   3. "拉绳平滑"：从头开始，若两个非相邻点直接互见则跳过中间点
//   结果：路径折点最少，折点间均为任意角度直线，完全绕开围墙
// ══════════════════════════════════════════════════════

/**
 * 保留此函数供 main.js 调用（API 兼容），现在是空操作。
 * 格子寻路不需要预构建图，每次调用 findPathContinuous 时动态计算。
 */
export function rebuildNavMesh() {}

/**
 * 找从 (sx,sy) 到 (tx,ty) 的平滑路径（像素坐标）。
 *
 * @param {boolean} useNoise  true = 加随机噪声（普通怪物，路线各不相同）
 *                            false = 最优路线（Boss）
 * @returns {{ x, y }[]}
 */
export function findPathContinuous(sx, sy, tx, ty, useNoise = false) {
  // 起终点直接互见：一条直线即可
  if (_hasLOS(sx, sy, tx, ty)) return [{ x: sx, y: sy }, { x: tx, y: ty }];

  const startCol = Math.max(0, Math.min(COLS - 1, Math.floor(sx / CELL)));
  const startRow = Math.max(0, Math.min(ROWS - 1, Math.floor(sy / CELL)));
  const endCol   = Math.max(0, Math.min(COLS - 1, Math.floor(tx / CELL)));
  const endRow   = Math.max(0, Math.min(ROWS - 1, Math.floor(ty / CELL)));

  // 8 方向格子寻路（围墙高代价，自动找缺口）
  const gridPath = useNoise
    ? findPathRandom(startCol, startRow, endCol, endRow)
    : findPath(startCol, startRow, endCol, endRow);

  if (!gridPath.length) return [{ x: sx, y: sy }, { x: tx, y: ty }];

  // 格子路径 → 像素路径（各格中心）
  const waypoints = [
    { x: sx, y: sy },
    ...gridPath.map(({ col, row }) => ({ x: (col + 0.5) * CELL, y: (row + 0.5) * CELL })),
    { x: tx, y: ty },
  ];

  // 路径平滑：跳过可直接互见的中间节点
  return _stringPull(waypoints);
}

// ── 拉绳平滑（String Pulling）─────────────────────────

/**
 * 贪心地从当前节点找最远可见节点，依次加入结果路径。
 * 结果路径中每两个相邻节点之间视线无阻挡，路径折点最少。
 */
function _stringPull(waypoints) {
  if (waypoints.length <= 2) return waypoints;

  const result = [waypoints[0]];
  let i = 0;

  while (i < waypoints.length - 1) {
    const from = result[result.length - 1];
    // 从最远处往回找，找到第一个与 from 直接互见的节点
    let j = waypoints.length - 1;
    while (j > i + 1 && !_hasLOS(from.x, from.y, waypoints[j].x, waypoints[j].y)) {
      j--;
    }
    result.push(waypoints[j]);
    i = j;
  }

  return result;
}

// ── 视线检测 ──────────────────────────────────────────

/**
 * 双平行线 LOS：在原线两侧各偏移 0.12 格，
 * 防止路径从围墙夹角缝隙切角穿过。
 */
function _hasLOS(ax, ay, bx, by) {
  const dx  = bx - ax;
  const dy  = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return true;
  const margin = CELL * 0.12;
  const nx = (-dy / len) * margin;
  const ny = ( dx / len) * margin;
  return _segClear(ax + nx, ay + ny, bx + nx, by + ny) &&
         _segClear(ax - nx, ay - ny, bx - nx, by - ny);
}

/** 沿线段逐点采样（步长 0.4 格），检测是否经过围墙。 */
function _segClear(ax, ay, bx, by) {
  const gax = ax / CELL, gay = ay / CELL;
  const gbx = bx / CELL, gby = by / CELL;
  const dx    = gbx - gax;
  const dy    = gby - gay;
  const steps = Math.max(2, Math.ceil(Math.hypot(dx, dy) / 0.4));
  for (let i = 0; i <= steps; i++) {
    const t   = i / steps;
    const col = Math.floor(gax + dx * t);
    const row = Math.floor(gay + dy * t);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue;
    if (isObstacle(col, row))                   return false;
    if (getBuilding(col, row)?.type === 'wall') return false;
  }
  return true;
}
