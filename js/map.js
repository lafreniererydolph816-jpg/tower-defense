import { COLS, ROWS, CORE_COL, CORE_ROW } from './config.js';
import { BUILDINGS } from './buildings.js';
import { getBuildingWideDamageFactor } from './talents.js';

// ══════════════════════════════════════════════════════
//  地图数据模型
//
//  grid[row][col] = {
//    type,                                // 建筑类型（同格所有实例相同）
//    instances: [{ hp, maxHp, attackTimer }, ...]
//      - 围墙固定 1 个实例（占整格）
//      - 其他建筑最多 4 个实例（四象限布局）
//  } | null
// ══════════════════════════════════════════════════════

const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));

// 围墙变更回调（供 NavMesh 重建使用）
let _wallChangedCb = null;
export function setOnWallChanged(cb) { _wallChangedCb = cb; }

// ── 放置 ──────────────────────────────────────────────

/**
 * 在指定格子放置一个建筑实例。
 *   - 格子为空：创建新格子（type + 第 1 个实例）
 *   - 格子已有同类建筑且不足 4 个（围墙不可叠加）：追加一个实例
 *   - 格子为不同建筑 / 已满 / 围墙已存在：返回 false
 * @param {number} hpOverride  可选，覆盖建筑配置中的初始 HP（用于围墙升级后的血量）
 * @returns {boolean} 是否成功放置
 */
export function placeBuilding(col, row, type, hpOverride) {
  if (!isValidCell(col, row)) return false;
  if (isCore(col, row))       return false;
  if (isObstacle(col, row))   return false;  // 天然障碍不可建造

  const stats = BUILDINGS[type];
  const hp    = hpOverride ?? stats?.hp ?? 100;
  const cell  = grid[row][col];

  if (cell) {
    if (cell.type !== type)         return false;  // 不同建筑类型
    if (type === 'wall')            return false;  // 围墙：单格限一座
    if (cell.instances.length >= 4) return false;  // 其他建筑：已满
    cell.instances.push({ hp, maxHp: hp, attackTimer: 0 });
  } else {
    grid[row][col] = {
      type,
      instances: [{ hp, maxHp: hp, attackTimer: 0 }],
    };
    if (type === 'wall') _wallChangedCb?.();
  }
  return true;
}

// ── 移除 ──────────────────────────────────────────────

/**
 * 移除整格建筑（全部实例）。
 */
export function removeBuilding(col, row) {
  if (!isValidCell(col, row)) return;
  const wasWall = grid[row][col]?.type === 'wall';
  grid[row][col] = null;
  if (wasWall) _wallChangedCb?.();
}

/**
 * 移除单个实例（按索引）。
 * 最后一个实例被删除时整格清空。
 */
export function removeInstance(col, row, idx) {
  const cell = grid[row][col];
  if (!cell || idx < 0 || idx >= cell.instances.length) return;
  const wasWall = cell.type === 'wall';
  cell.instances.splice(idx, 1);
  if (cell.instances.length === 0) {
    grid[row][col] = null;
    if (wasWall) _wallChangedCb?.();
  }
}

// ── 伤害 ──────────────────────────────────────────────

/**
 * 对建筑格造成伤害，优先扣除第一个存活实例的血量。
 * 实例血量归零时自动移除；最后一个实例移除后整格消失。
 * @returns {boolean} 整格是否被摧毁
 */
export function damageBuilding(col, row, amount) {
  const cell = getBuilding(col, row);
  if (!cell) return false;

  const dmg = amount * getBuildingWideDamageFactor();

  // 总伤害作用于第一个存活实例
  for (let i = 0; i < cell.instances.length; i++) {
    const inst = cell.instances[i];
    if (inst.hp > 0) {
      inst.hp -= dmg;
      if (inst.hp <= 0) {
        const wasWall = cell.type === 'wall';
        cell.instances.splice(i, 1);
        if (cell.instances.length === 0) {
          grid[row][col] = null;
          if (wasWall) _wallChangedCb?.();
          return true;   // 整格摧毁
        }
      }
      return false;      // 格子仍存在
    }
  }
  return false;
}

// ── 查询 ──────────────────────────────────────────────

/**
 * 返回格子对象，无建筑则返回 null。
 */
export function getBuilding(col, row) {
  if (!isValidCell(col, row)) return null;
  return grid[row][col];
}

/**
 * 计算格子所有实例的总当前血量。
 */
export function getCellHp(col, row) {
  const cell = grid[row]?.[col];
  if (!cell) return 0;
  return cell.instances.reduce((s, i) => s + Math.max(0, i.hp), 0);
}

/**
 * 计算格子所有实例的总最大血量。
 */
export function getCellMaxHp(col, row) {
  const cell = grid[row]?.[col];
  if (!cell) return 0;
  return cell.instances.reduce((s, i) => s + i.maxHp, 0);
}

// ── 围墙全局升级 ─────────────────────────────────────

/**
 * 将地图上所有围墙实例的 maxHp 更新为新值，
 * 并按原血量比例缩放当前 hp（升级不完全回血，比例不变）。
 */
export function upgradeWallsHp(newMaxHp) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      if (!cell || cell.type !== 'wall') continue;
      for (const inst of cell.instances) {
        const ratio   = inst.maxHp > 0 ? inst.hp / inst.maxHp : 1;
        inst.maxHp    = newMaxHp;
        inst.hp       = Math.max(1, Math.round(newMaxHp * ratio));
      }
    }
  }
}

/** 统计地图上围墙实例总数（天赋「以守为攻」等） */
export function countWallInstances() {
  return countBuildingInstances('wall');
}

/** 统计地图上指定类型建筑实例总数 */
export function countBuildingInstances(type) {
  let n = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      if (cell?.type === type) n += cell.instances.length;
    }
  }
  return n;
}

// ── 清图 ──────────────────────────────────────────────

export function clearMap() {
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      grid[r][c] = null;
}

// ── 障碍物（不可破坏天然地形）───────────────────────────

const obstacleGrid = Array.from({ length: ROWS }, () => Array(COLS).fill(false));

export function isObstacle(col, row) {
  return col >= 0 && col < COLS && row >= 0 && row < ROWS && obstacleGrid[row][col];
}

export function clearObstacles() {
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      obstacleGrid[r][c] = false;
}

/**
 * 随机生成地形障碍物（团块扩散算法）。
 * 每次开局调用，障碍物不可建造、不可攻击、怪物必须绕行。
 */
export function generateObstacles() {
  const EDGE_MARGIN = 2;   // 边缘保留：距离地图边缘 2 格内不生成障碍
  const CORE_SAFE   = 4;   // 核心格 Manhattan 距离安全区

  const forbidden = (c, r) =>
    c < EDGE_MARGIN || c >= COLS - EDGE_MARGIN ||
    r < EDGE_MARGIN || r >= ROWS - EDGE_MARGIN ||
    Math.abs(c - CORE_COL) + Math.abs(r - CORE_ROW) <= CORE_SAFE;

  const DIRS4 = [[0, 1], [0, -1], [1, 0], [-1, 0]];

  for (let attempt = 0; attempt < 10; attempt++) {
    clearObstacles();
    // 团块数量区间：47~63
    const clusterCount = 47 + Math.floor(Math.random() * 17); // 47~63 个团块

    for (let i = 0; i < clusterCount; i++) {
      // 随机选种子
      let sc, sr, tries = 0;
      do {
        sc = EDGE_MARGIN + Math.floor(Math.random() * (COLS - EDGE_MARGIN * 2));
        sr = EDGE_MARGIN + Math.floor(Math.random() * (ROWS - EDGE_MARGIN * 2));
        tries++;
      } while ((forbidden(sc, sr) || obstacleGrid[sr][sc]) && tries < 40);

      if (forbidden(sc, sr)) continue;

      // 团块生长（1~3 步）
      const cluster = [{ col: sc, row: sr }];
      const growSteps = 1 + Math.floor(Math.random() * 3);
      for (let g = 0; g < growSteps; g++) {
        const base = cluster[Math.floor(Math.random() * cluster.length)];
        const [dc, dr] = DIRS4[Math.floor(Math.random() * 4)];
        const nc = base.col + dc;
        const nr = base.row + dr;
        if (!forbidden(nc, nr) && !cluster.some(p => p.col === nc && p.row === nr)) {
          cluster.push({ col: nc, row: nr });
        }
      }

      for (const { col, row } of cluster) {
        if (!forbidden(col, row)) obstacleGrid[row][col] = true;
      }
    }

    if (_obstaclePathsValid()) return;
  }

  // 所有重试均失败：清空障碍确保游戏可玩
  clearObstacles();
}

/** BFS 从核心出发（8 方向，跳过障碍），验证四条边均可到达。 */
function _obstaclePathsValid() {
  const visited = new Set();
  const queue   = [{ col: CORE_COL, row: CORE_ROW }];
  visited.add(`${CORE_COL},${CORE_ROW}`);
  const DIRS8   = [[0,1],[0,-1],[1,0],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
  let top = false, bot = false, left = false, right = false;

  while (queue.length) {
    const { col, row } = queue.shift();
    if (row === 0)         top   = true;
    if (row === ROWS - 1)  bot   = true;
    if (col === 0)         left  = true;
    if (col === COLS - 1)  right = true;
    if (top && bot && left && right) return true;

    for (const [dc, dr] of DIRS8) {
      const nc = col + dc, nr = row + dr;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      const key = `${nc},${nr}`;
      if (visited.has(key) || obstacleGrid[nr][nc]) continue;
      visited.add(key);
      queue.push({ col: nc, row: nr });
    }
  }
  return top && bot && left && right;
}

// ── 工具 ──────────────────────────────────────────────

export function isCore(col, row) {
  return col === CORE_COL && row === CORE_ROW;
}

export function isValidCell(col, row) {
  return col >= 0 && col < COLS && row >= 0 && row < ROWS;
}
