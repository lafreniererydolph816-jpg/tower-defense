import { COLS, ROWS, CORE_COL, CORE_ROW, CELL } from './config.js';
import { findPathContinuous } from './navmesh.js';
import { getBuilding, damageBuilding, isObstacle } from './map.js';
import {
  getWallReflectRatio, getWallDamageTakenMult, getWallMonsterDmgMult,
  getCorpseExplosionRatio, getGlobalMonsterSlowRatio,
  hasBreakthroughExecute,
  hasBreakthroughArmorBreak,
  getBreakthroughLowHpDmgMult,
  getBreakthroughHighHpDmgMult,
  getBreakthroughRuinExtraHpFraction,
  getReapDamageMult,
  getExecuteHpRatio,
  getArmorBreakTargetHpRatio,
  getBreakthroughHalfHpRatio,
} from './talents.js';
import { addAttackFX, addDamageNumber } from './fx.js';

/** 攻击动画持续时长（秒） */
const ATTACK_ANIM_DUR = 0.15;

// ══════════════════════════════════════════════════════
//  怪物数值配置（修改此处即可调整所有怪物属性）
// ══════════════════════════════════════════════════════
export const MONSTER_STATS = {
  normal: {
    hp:           25,   // 血量
    speed:        1.0,  // 移动速度（格/秒）
    attackPower:  5,    // 攻击力（每次攻击对建筑造成的伤害）
    attackSpeed:  1.0,  // 攻击速度（次/秒）
    attackRange:  0.1,  // 攻击范围（格）
    coreDamage:   25,   // 到达核心时对核心造成的伤害
    size:         1,    // 占格边长（1 = 1×1）
    color:        '#ff4444',
    borderColor:  '#cc0000',
    reward:       10,
  },
  boss: {
    hp:           1000, // 血量
    speed:        0.3,  // 移动速度（格/秒）
    attackPower:  50,   // 攻击力（每次攻击对建筑造成的伤害）
    attackSpeed:  1.0,  // 攻击速度（次/秒）
    attackRange:  0.1,  // 攻击范围（格）
    coreDamage:   100,  // 到达核心时对核心造成的伤害
    size:         1,    // 占格边长（1 = 1×1）
    color:        '#cc0000',
    borderColor:  '#880000',
    reward:       500,
  },
  /** 核心突破试炼精英（仅试炼；数值由 spawnTrialElite 乘 mult） */
  elite: {
    hp:           800,
    speed:        0.85,
    attackPower:  25,
    attackSpeed:  1.0,
    attackRange:  0.1,
    coreDamage:   80,
    size:         1,
    color:        '#9b59b6',
    borderColor:  '#6c3483',
    reward:       0,
  },
};

/** 波次精英：在普通怪数值 × 波次倍率基础上再乘以下系数（介于普通与 Boss 之间） */
export const ELITE_VARIANT = {
  tank: {
    hp: 3.2, speed: 0.62, atk: 1.05, core: 1.35,
    color: '#748ffc', borderColor: '#364fc7', label: 'T',
  },
  summoner: {
    hp: 1.6, speed: 0.58, atk: 0.8, core: 0.9,
    color: '#da77f2', borderColor: '#9c36b5', label: '\u03A3',
  },
  assassin: {
    hp: 0.85, speed: 1.5, atk: 1.75, core: 1.2,
    color: '#38d9a9', borderColor: '#087f5b', label: 'A',
  },
};

export const WAVE_NORMAL_PER_WAVE = 60;
export const WAVE_ELITE_PER_WAVE  = 10;
const SUMMON_INTERVAL_SEC  = 10;
const SUMMON_BATCH_SIZE    = 3;
const SUMMON_MAX_BATCHES   = 5;   // 每只召唤者最多 5 批
const SUMMON_GLOBAL_CAP    = 100; // 全场由精英召唤出的普通怪上限（累计生成次数）
/** 召唤物生成点与召唤精英中心的距离上限（格，相对各格中心点） */
const SUMMON_SPAWN_MAX_DIST_CELLS = 0.7; // 生成范围半径（格）

// ══════════════════════════════════════════════════════
//  内部状态
// ══════════════════════════════════════════════════════
const monsters    = [];
let   callbacks   = {};
const spawnTimers = []; // 所有挂起的生成 setTimeout ID
let   summonSpawnTotal = 0; // 本局由召唤精英产出的普通怪计数（clearMonsters 清零）

// ── 公开 API ──────────────────────────────────────────

/**
 * 初始化怪物系统，注入事件回调。
 * @param {{ onReachCore, onMonsterDied }} cbs
 */
export function initMonsters(cbs = {}) {
  callbacks = cbs;
}

export function getMonsters() {
  return monsters;
}

/**
 * 普通阶段：基础 30 只普通 + 5 只精英（坦克 / 召唤 / 刺客随机），
 * 支持用 spawnRateMultiplier 将“生成数量”整体按比例放大（区间 1~4）。
 * @param {number} phaseDuration   派出总时长（秒）
 * @param {{hp,atk,speed,coreDmg}} mults  各属性倍率（默认 1）
 * @param {number} spawnRateMultiplier  生成数量倍率（默认 1）
 */
export function spawnNormalWave(phaseDuration = 10, mults = {}, spawnRateMultiplier = 1) {
  clearSpawnTimers();
  const variants = Object.keys(ELITE_VARIANT);
  const schedule = [];

  const normalCount = Math.max(1, Math.round(WAVE_NORMAL_PER_WAVE * spawnRateMultiplier));
  const eliteCount  = Math.max(1, Math.round(WAVE_ELITE_PER_WAVE * spawnRateMultiplier));

  for (let i = 0; i < normalCount; i++) schedule.push({ kind: 'normal' });

  // 为了让精英分布更均匀：同一波内按 tank/summoner/assassin 轮转分配 variant
  for (let i = 0; i < eliteCount; i++) {
    schedule.push({ kind: 'elite', variant: variants[i % variants.length] });
  }
  // Fisher–Yates 洗牌，精英出现时间随机分布
  for (let i = schedule.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [schedule[i], schedule[j]] = [schedule[j], schedule[i]];
  }
  const total = schedule.length;
  const interval = (phaseDuration * 1000) / total;
  for (let i = 0; i < total; i++) {
    const entry = schedule[i];
    const id = setTimeout(() => {
      const { col, row } = _randomEdgeCell(1);
      if (entry.kind === 'normal') _spawnMonster('normal', col, row, mults);
      else _spawnWaveElite(entry.variant, col, row, mults);
    }, i * interval);
    spawnTimers.push(id);
  }
}

/**
 * 取消所有挂起的怪物生成计划（阶段切换 / 重启时调用）。
 */
export function clearSpawnTimers() {
  while (spawnTimers.length > 0) {
    clearTimeout(spawnTimers.pop());
  }
}

/**
 * 在地图四边中心各生成一只 Boss（共 4 只）。
 * @param {{hp,atk,speed,coreDmg}} mults  各属性倍率（默认 1）
 */
export function spawnBossWave(mults = {}) {
  const cx = Math.floor(COLS / 2) - 1;
  const cy = Math.floor(ROWS / 2) - 1;
  const positions = [
    { col: cx, row: 0        },
    { col: cx, row: ROWS - 2 },
    { col: 0,  row: cy       },
    { col: COLS - 2, row: cy },
  ];
  for (const { col, row } of positions) {
    _spawnMonster('boss', col, row, mults);
  }
}

/**
 * 核心突破：生成多只试炼精英。
 * @param {number} powerMult 血量/攻击/核心伤害等综合倍率
 * @param {number} count     试炼精英数量（默认 1）
 */
export function spawnTrialElite(powerMult = 1, count = 1) {
  const cx = Math.floor(COLS / 2) - 1;
  const cy = Math.floor(ROWS / 2) - 1;
  const positions = [
    { col: cx, row: 0 },
    { col: cx, row: ROWS - 2 },
    { col: 0, row: cy },
    { col: COLS - 2, row: cy },
  ];

  const n = Math.max(1, Math.floor(count || 1));
  for (let i = 0; i < n; i++) {
    const base = positions[i % positions.length];

    // 在基准点 3x3 内找一个尽量空的位置，避免多只精英重叠在同一格
    let spawned = false;
    for (let t = 0; t < 10; t++) {
      const dc = Math.floor(Math.random() * 3) - 1; // -1..1
      const dr = Math.floor(Math.random() * 3) - 1; // -1..1
      const c = base.col + dc;
      const r = base.row + dr;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      if (getBuilding(c, r) || isObstacle(c, r)) continue;
      _spawnTrialEliteAt(c, r, powerMult);
      spawned = true;
      break;
    }
    if (!spawned) _spawnTrialEliteAt(base.col, base.row, powerMult);
  }
}

function _spawnTrialEliteAt(col, row, powerMult) {
  _spawnMonster('elite', col, row, {
    hp: powerMult, atk: powerMult, speed: 1, coreDmg: powerMult,
  }, { trialElite: true });
}

/**
 * 试炼中止/失败时清理剩余试炼精英，避免多个精英在 trial 结束后仍残留。
 */
export function clearTrialElites() {
  for (let i = monsters.length - 1; i >= 0; i--) {
    const m = monsters[i];
    if (m.trialElite) {
      monsters.splice(i, 1);
    }
  }
}

/**
 * 每帧调用，推进所有怪物的移动或攻击逻辑。
 * @param {number} dt 上一帧到当前帧的时间差（秒）
 */
export function updateMonsters(dt) {
  for (let i = monsters.length - 1; i >= 0; i--) {
    const m = monsters[i];
    if (m.dead || m.reachedCore) {
      monsters.splice(i, 1);
      continue;
    }
    if (m.attackAnimT > 0) m.attackAnimT = Math.max(0, m.attackAnimT - dt);
    _updateSummoner(m, dt);
    if (m.state === 'attacking') {
      _handleAttack(m, dt);
    } else {
      _moveMonster(m, dt);
    }
  }
}

/**
 * 对指定怪物造成伤害。
 * @param {object} monster
 * @param {number} amount
 * @param {{ source?: 'flamethrower', showBuildingDamage?: boolean }} [opts]
 *   喷火器 tick 不触发「破败」当前生命加成；`showBuildingDamage` 为真时飘伤害字（塔/核心武装/围墙反弹等）
 */
export function damageMonster(monster, amount, opts = {}) {
  if (!monster || monster.dead || monster.reachedCore) return;

  // 斩杀：当前生命比例 ≤ 阈值时，任意有效结算直接击杀
  if (hasBreakthroughExecute() && monster.maxHp > 0) {
    const r = monster.hp / monster.maxHp;
    const execTh = getExecuteHpRatio();
    if (r <= execTh + 1e-9) {
      if (opts.showBuildingDamage && monster.hp > 0) {
        addDamageNumber(monster.x, monster.y, monster.hp, { kind: 'execute' });
      }
      monster.hp = 0;
      monster.dead = true;
      callbacks.onMonsterDied?.(monster);
      return;
    }
  }

  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return;

  // 破甲：满血时本次伤害不扣数值，生命改为最大值的 70%
  if (hasBreakthroughArmorBreak() && monster.maxHp > 0 && monster.hp >= monster.maxHp) {
    const ar = getArmorBreakTargetHpRatio();
    monster.hp = Math.max(1, Math.floor(monster.maxHp * ar));
    return;
  }

  const half = getBreakthroughHalfHpRatio();
  const ratioHp = monster.maxHp > 0 ? monster.hp / monster.maxHp : 1;
  let mult = 1;
  if (ratioHp <= half) mult *= getBreakthroughLowHpDmgMult();
  if (ratioHp > half) mult *= getBreakthroughHighHpDmgMult();

  let dmg = raw * mult;
  dmg *= getReapDamageMult();

  const ruinFrac = getBreakthroughRuinExtraHpFraction(monster, opts.source);
  if (ruinFrac > 0) {
    dmg += Math.floor(monster.hp * ruinFrac);
  }

  const dealt    = Math.round(dmg);
  const prevHp   = monster.hp;
  const showLoss = Math.min(Math.max(0, dealt), prevHp);
  monster.hp     = Math.max(0, prevHp - dealt);
  if (opts.showBuildingDamage && showLoss > 0) {
    addDamageNumber(monster.x, monster.y, showLoss);
  }
  if (monster.hp <= 0) {
    monster.dead = true;
    callbacks.onMonsterDied?.(monster);
  }
}

/** 击杀时尸爆天赋：对死亡怪周围 1 格内其他怪造成伤害（试炼精英不触发） */
export function applyCorpseExplosionFromDeath(deadM) {
  const ratio = getCorpseExplosionRatio();
  if (ratio <= 0 || deadM.trialElite) return;
  const splash = deadM.maxHp * ratio;
  if (splash <= 0) return;
  const cx = deadM.x / CELL;
  const cy = deadM.y / CELL;
  for (const m of monsters) {
    if (m === deadM || m.dead || m.reachedCore) continue;
    const mx = m.x / CELL;
    const my = m.y / CELL;
    if ((mx - cx) ** 2 + (my - cy) ** 2 > 1.0001) continue;
    damageMonster(m, Math.max(1, Math.round(splash)));
  }
}

function _monsterSlowFactor() {
  return Math.max(0.05, 1 - getGlobalMonsterSlowRatio());
}

/**
 * 清空所有怪物并取消挂起的生成计划。
 */
export function clearMonsters() {
  clearSpawnTimers();
  monsters.length = 0;
  summonSpawnTotal = 0;
}

/**
 * 击退一只怪物：沿指定方向推 1 格，并重新规划路径。
 * 若目标格为自然障碍或有建筑则不移动（仅取消攻击状态）。
 * @param {object} m      怪物对象
 * @param {number} dirX   方向单位向量 X
 * @param {number} dirY   方向单位向量 Y
 */
export function knockbackMonster(m, dirX, dirY) {
  if (m.dead || m.reachedCore) return;
  const newX = Math.max(CELL * 0.1, Math.min((COLS - 0.1) * CELL, m.x + dirX * CELL));
  const newY = Math.max(CELL * 0.1, Math.min((ROWS - 0.1) * CELL, m.y + dirY * CELL));
  const newCol = Math.max(0, Math.min(COLS - 1, Math.floor(newX / CELL)));
  const newRow = Math.max(0, Math.min(ROWS - 1, Math.floor(newY / CELL)));
  if (isObstacle(newCol, newRow) || getBuilding(newCol, newRow)) return;
  m.x   = newX;
  m.y   = newY;
  m.col = newCol;
  m.row = newRow;
  const targetX = (CORE_COL + 0.5) * CELL;
  const targetY = (CORE_ROW + 0.5) * CELL;
  m.pixelPath = _choosePath(
    m.x, m.y, targetX, targetY,
    m.type === 'normal' || (m.type === 'elite' && !m.trialElite),
  );
  m.pathIndex    = 1;
  m.state        = 'moving';
  m.attackTarget = null;
}

/**
 * 围墙发生变化后，重新为所有存活怪物从当前位置计算路径。
 * 由 main.js 在 NavMesh 重建完成后调用。
 */
export function recalculateAllPaths() {
  const targetX = (CORE_COL + 0.5) * CELL;
  const targetY = (CORE_ROW + 0.5) * CELL;
  for (const m of monsters) {
    if (m.dead || m.reachedCore) continue;
    m.pixelPath    = _choosePath(
      m.x, m.y, targetX, targetY,
      m.type === 'normal' || (m.type === 'elite' && !m.trialElite),
    );
    m.pathIndex    = 1;
    m.state        = 'moving';
    m.attackTarget = null;
  }
}

// ── 路径辅助 ──────────────────────────────────────────

/**
 * 计算像素路径的总长度（各线段之和）。
 */
function _pathLength(path) {
  let len = 0;
  for (let i = 1; i < path.length; i++) {
    len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }
  return len;
}

/**
 * 路径决策：比较「直线穿越」与「绕路」两种方案。
 *
 * 规则：
 *   设 A = 直线距离（无视围墙的最短路），B = NavMesh 绕路距离。
 *   若 A < B 且 (B - A) > A / 3 → 选择直线（绕路超过直线 33%，直接凿墙）
 *   否则 → 选择 NavMesh 绕路（缺口可用，值得绕行）
 *
 * @returns {{ x, y }[]}  选定的像素路径
 */
function _choosePath(sx, sy, tx, ty, useNoise = false) {
  const wallPath   = findPathContinuous(sx, sy, tx, ty, useNoise);
  const straightA  = Math.hypot(tx - sx, ty - sy);   // 无阻碍直线距离
  const wallDist   = _pathLength(wallPath);

  // 绕路比直线长超过 1/3 → 选直线（穿墙而过，遇墙则攻）
  // 但天然障碍不可破坏，直线若穿过障碍则必须走 NavMesh。
  if (
    straightA < wallDist &&
    (wallDist - straightA) > straightA / 3 &&
    !_lineHitsObstacle(sx, sy, tx, ty)
  ) {
    return [{ x: sx, y: sy }, { x: tx, y: ty }];
  }
  return wallPath;
}

/**
 * 检测线段是否经过天然障碍格（障碍不可破坏，不能像围墙那样直穿）。
 * 采样步长与 navmesh LOS 接近：约 0.35 格，覆盖速度与精度平衡。
 */
function _lineHitsObstacle(ax, ay, bx, by) {
  const gax = ax / CELL;
  const gay = ay / CELL;
  const gbx = bx / CELL;
  const gby = by / CELL;
  const dx = gbx - gax;
  const dy = gby - gay;
  const steps = Math.max(2, Math.ceil(Math.hypot(dx, dy) / 0.35));

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const col = Math.floor(gax + dx * t);
    const row = Math.floor(gay + dy * t);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue;
    if (isObstacle(col, row)) return true;
  }
  return false;
}

// ── 内部逻辑 ──────────────────────────────────────────

/**
 * @param {{hp,atk,speed,coreDmg}} mults  各属性缩放倍率
 * @param {{ trialElite?: boolean }} opts  试炼精英标记（仅 type==='elite'）
 */
function _spawnMonster(type, col, row, mults = {}, opts = {}) {
  const stats     = MONSTER_STATS[type];
  const hpMult    = mults.hp     ?? 1;
  const atkMult   = mults.atk    ?? 1;
  const speedMult = mults.speed  ?? 1;
  const dmgMult   = mults.coreDmg ?? atkMult;  // 核心伤害跟随攻击倍率
  const trialElite = type === 'elite' && !!opts.trialElite;

  // ── 起始像素坐标 ──────────────────────────────────
  let px = (col + stats.size / 2) * CELL;
  let py = (row + stats.size / 2) * CELL;

  // 普通 / 波次精英在出生格内加随机偏移
  if (type === 'normal' || (type === 'elite' && !trialElite)) {
    const jitter = CELL * 0.35;
    const ox     = (Math.random() - 0.5) * 2 * jitter;
    const oy     = (Math.random() - 0.5) * 2 * jitter;
    const nc = Math.floor((px + ox) / CELL);
    const nr = Math.floor((py + oy) / CELL);
    if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS && !getBuilding(nc, nr)) {
      px += ox;
      py += oy;
    }
  }

  px = Math.max(CELL * 0.1, Math.min((COLS - 0.1) * CELL, px));
  py = Math.max(CELL * 0.1, Math.min((ROWS - 0.1) * CELL, py));

  const targetX = (CORE_COL + 0.5) * CELL;
  const targetY = (CORE_ROW + 0.5) * CELL;
  const useNoise = type === 'normal' || (type === 'elite' && !trialElite);
  const pixelPath = _choosePath(px, py, targetX, targetY, useNoise);

  monsters.push({
    type,
    eliteVariant: trialElite ? 'trial' : null,
    col: Math.max(0, Math.min(COLS - 1, Math.floor(px / CELL))),
    row: Math.max(0, Math.min(ROWS - 1, Math.floor(py / CELL))),
    x: px, y: py,
    pixelPath,
    pathIndex: 1,
    hp:          Math.round(stats.hp          * hpMult),
    maxHp:       Math.round(stats.hp          * hpMult),
    speed:       stats.speed                  * speedMult,
    attackPower: Math.round(stats.attackPower * atkMult),
    attackSpeed: stats.attackSpeed,
    attackRange: stats.attackRange,
    coreDamage:  Math.round(stats.coreDamage  * dmgMult),
    size:        stats.size,
    color:       stats.color,
    borderColor: stats.borderColor,
    reward:      stats.reward,
    state:        'moving',
    attackTarget: null,
    attackTimer:  0,
    reachedCore:  false,
    dead:         false,
    trialElite,
    summoned:     false,
    eliteLabel:   trialElite ? '!' : null,
    attackAnimT:    0,
    attackAnimMaxT: ATTACK_ANIM_DUR,
    attackAnimDirX: 0,
    attackAnimDirY: 0,
  });
}

/**
 * 波次精英：以普通怪为底 × 变种系数 × 波次倍率。
 * @param {'tank'|'summoner'|'assassin'} variant
 */
function _spawnWaveElite(variant, col, row, mults = {}) {
  const v = ELITE_VARIANT[variant];
  if (!v) return;
  const base = MONSTER_STATS.normal;
  const hpMult    = (mults.hp     ?? 1) * v.hp;
  const atkMult   = (mults.atk    ?? 1) * v.atk;
  const speedMult = (mults.speed  ?? 1) * v.speed;
  const dmgMult   = (mults.coreDmg ?? mults.atk ?? 1) * v.core;

  let px = (col + base.size / 2) * CELL;
  let py = (row + base.size / 2) * CELL;
  const jitter = CELL * 0.35;
  const ox = (Math.random() - 0.5) * 2 * jitter;
  const oy = (Math.random() - 0.5) * 2 * jitter;
  const nc = Math.floor((px + ox) / CELL);
  const nr = Math.floor((py + oy) / CELL);
  if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS && !getBuilding(nc, nr)) {
    px += ox;
    py += oy;
  }
  px = Math.max(CELL * 0.1, Math.min((COLS - 0.1) * CELL, px));
  py = Math.max(CELL * 0.1, Math.min((ROWS - 0.1) * CELL, py));

  const targetX = (CORE_COL + 0.5) * CELL;
  const targetY = (CORE_ROW + 0.5) * CELL;
  const pixelPath = _choosePath(px, py, targetX, targetY, true);

  const summonMults = {
    hp: mults.hp ?? 1,
    atk: mults.atk ?? 1,
    speed: mults.speed ?? 1,
    coreDmg: mults.coreDmg ?? mults.atk ?? 1,
  };

  monsters.push({
    type: 'elite',
    eliteVariant: variant,
    col: Math.max(0, Math.min(COLS - 1, Math.floor(px / CELL))),
    row: Math.max(0, Math.min(ROWS - 1, Math.floor(py / CELL))),
    x: px, y: py,
    pixelPath,
    pathIndex: 1,
    hp:          Math.round(base.hp          * hpMult),
    maxHp:       Math.round(base.hp          * hpMult),
    speed:       base.speed                  * speedMult,
    attackPower: Math.round(base.attackPower * atkMult),
    attackSpeed: base.attackSpeed,
    attackRange: base.attackRange,
    coreDamage:  Math.round(base.coreDamage  * dmgMult),
    size:        base.size,
    color:       v.color,
    borderColor: v.borderColor,
    eliteLabel:  v.label,
    reward:      Math.round(base.reward * 2),
    state:        'moving',
    attackTarget: null,
    attackTimer:  0,
    reachedCore:  false,
    dead:         false,
    trialElite:   false,
    summoned:     false,
    summonMults:  variant === 'summoner' ? { ...summonMults } : null,
    summonAcc:    0,
    summonBatches: 0,
    attackAnimT:    0,
    attackAnimMaxT: ATTACK_ANIM_DUR,
    attackAnimDirX: 0,
    attackAnimDirY: 0,
  });
}

function _updateSummoner(m, dt) {
  if (m.type !== 'elite' || m.eliteVariant !== 'summoner' || m.trialElite) return;
  if (m.summonBatches >= SUMMON_MAX_BATCHES) return;

  m.summonAcc = (m.summonAcc || 0) + dt;
  if (m.summonAcc < SUMMON_INTERVAL_SEC) return;
  m.summonAcc = 0;

  // 计算"后方"方向：从核心指向召唤者（即面向核心的反方向）
  const targetX = (CORE_COL + 0.5) * CELL;
  const targetY = (CORE_ROW + 0.5) * CELL;
  const toCoreX = targetX - m.x;
  const toCoreY = targetY - m.y;
  const coreDist = Math.hypot(toCoreX, toCoreY) || 1;
  const backDirX = -toCoreX / coreDist;
  const backDirY = -toCoreY / coreDist;

  const mults = m.summonMults || {};
  let spawned = 0;
  for (let n = 0; n < SUMMON_BATCH_SIZE; n++) {
    if (summonSpawnTotal >= SUMMON_GLOBAL_CAP) break;
    if (_spawnSummonedNormalNear(m.x, m.y, backDirX, backDirY, mults)) {
      summonSpawnTotal++;
      spawned++;
    }
  }
  if (spawned > 0) m.summonBatches = (m.summonBatches || 0) + 1;
}

/**
 * 在召唤精英中心 (sx,sy) 的后方 SUMMON_SPAWN_MAX_DIST_CELLS 格内找空位生成普通怪。
 * "后方"指面向核心的反方向（backDirX/Y 为单位向量）。
 * 候选格必须在该方向一侧（dot > 0）且距离在半径内。
 */
function _spawnSummonedNormalNear(sx, sy, backDirX, backDirY, mults) {
  const cx = sx / CELL;
  const cy = sy / CELL;
  const R  = SUMMON_SPAWN_MAX_DIST_CELLS;
  const R2 = R * R;

  const c0 = Math.floor(cx);
  const r0 = Math.floor(cy);
  const candidates = [];
  for (let dc = -2; dc <= 2; dc++) {
    for (let dr = -2; dr <= 2; dr++) {
      const c = c0 + dc;
      const r = r0 + dr;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      const gx = c + 0.5;
      const gy = r + 0.5;
      const dx = gx - cx;
      const dy = gy - cy;
      if (dx * dx + dy * dy > R2 + 1e-8) continue;
      // 只保留后方一侧（与后方向量同向）
      if (dx * backDirX + dy * backDirY < 0) continue;
      candidates.push([c, r]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (const [c, r] of candidates) {
    if (c === CORE_COL && r === CORE_ROW) continue;
    if (getBuilding(c, r) || isObstacle(c, r)) continue;
    _spawnMonster('normal', c, r, mults);
    monsters[monsters.length - 1].summoned = true;
    return true;
  }
  return false;
}

/** 单帧内单次位移上限（格），避免高速怪或大 dt 一帧跨过 attackRange(0.1) 导致「穿墙」 */
const MAX_MOVE_PER_SUBSTEP_CELLS = 0.06;

/**
 * 移动状态：每帧先检测攻击范围内是否有建筑，
 * 有则原地切换攻击状态；否则沿 NavMesh 像素路径推进。
 */
function _moveMonster(m, dt) {
  if (m.pathIndex >= m.pixelPath.length) {
    m.reachedCore = true;
    callbacks.onReachCore?.(m);
    return;
  }

  let budget = m.speed * CELL * dt * _monsterSlowFactor();
  const maxSeg = MAX_MOVE_PER_SUBSTEP_CELLS * CELL;

  while (budget > 1e-8) {
    const inRange = _findBuildingInRange(m);
    if (inRange) {
      m.state        = 'attacking';
      m.attackTarget = inRange;
      m.attackTimer  = 0;
      m.col = Math.max(0, Math.min(COLS - 1, Math.floor(m.x / CELL)));
      m.row = Math.max(0, Math.min(ROWS - 1, Math.floor(m.y / CELL)));
      return;
    }

    if (m.pathIndex >= m.pixelPath.length) {
      m.reachedCore = true;
      callbacks.onReachCore?.(m);
      m.col = Math.max(0, Math.min(COLS - 1, Math.floor(m.x / CELL)));
      m.row = Math.max(0, Math.min(ROWS - 1, Math.floor(m.y / CELL)));
      return;
    }

    const target = m.pixelPath[m.pathIndex];
    let dx       = target.x - m.x;
    let dy       = target.y - m.y;
    const dist   = Math.hypot(dx, dy);

    if (dist < 1e-6) {
      m.pathIndex++;
      continue;
    }

    const step = Math.min(budget, maxSeg, dist);
    m.x += (dx / dist) * step;
    m.y += (dy / dist) * step;
    budget -= step;

    if (step >= dist - 1e-6) {
      m.x = target.x;
      m.y = target.y;
      m.pathIndex++;
    }
  }

  m.col = Math.max(0, Math.min(COLS - 1, Math.floor(m.x / CELL)));
  m.row = Math.max(0, Math.min(ROWS - 1, Math.floor(m.y / CELL)));
}

/**
 * 攻击状态：按 attackSpeed 频率对目标建筑造成伤害。
 * 目标摧毁后重新扫描范围内建筑；若无则恢复移动。
 */
function _handleAttack(m, dt) {
  m.attackTimer -= dt;
  if (m.attackTimer > 0) return;

  m.attackTimer = 1 / (m.attackSpeed * _monsterSlowFactor());

  const { col, row } = m.attackTarget;
  const cell = getBuilding(col, row);
  const wasWall = cell?.type === 'wall';
  let dmg       = m.attackPower;
  if (wasWall) dmg *= getWallDamageTakenMult() * getWallMonsterDmgMult();
  damageBuilding(col, row, dmg);

  // ── 攻击动画 & 视效 ──────────────────────────────────
  const tx = (col + 0.5) * CELL;
  const ty = (row + 0.5) * CELL;
  const adx = tx - m.x;
  const ady = ty - m.y;
  const adist = Math.hypot(adx, ady) || 1;
  m.attackAnimT    = m.attackAnimMaxT;
  m.attackAnimDirX = adx / adist;
  m.attackAnimDirY = ady / adist;
  addAttackFX(m.type, tx, ty);

  const rr = getWallReflectRatio();
  if (wasWall && rr > 0) {
    damageMonster(m, dmg * rr, { showBuildingDamage: true });
  }

  if (!getBuilding(col, row)) {
    // 目标已摧毁，重新扫描范围
    const next = _findBuildingInRange(m);
    if (next) {
      m.attackTarget = next;
      m.attackTimer  = 0;
    } else {
      m.state        = 'moving';
      m.attackTarget = null;
    }
  }
}

/**
 * 以怪物当前像素坐标为圆心，在 attackRange 格半径内扫描最近的建筑。
 * 8方向移动后用圆形范围比路径前向扫描更自然准确。
 *
 * @returns {{ col, row } | null}
 */
function _findBuildingInRange(m) {
  // 怪物中心在格子坐标系中的位置（浮点）
  const cx    = m.x / CELL;
  const cy    = m.y / CELL;
  const range = m.attackRange;

  const minCol = Math.max(0,       Math.floor(cx - range));
  const maxCol = Math.min(COLS - 1, Math.ceil(cx  + range));
  const minRow = Math.max(0,       Math.floor(cy - range));
  const maxRow = Math.min(ROWS - 1, Math.ceil(cy  + range));

  let closestDist = Infinity;
  let closestCell = null;

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      if (!getBuilding(c, r)) continue;
      // 怪物中心到格子矩形 [c, c+1] × [r, r+1] 的最短距离（AABB）
      // 怪物在格子内部时距离为 0，贴边时为超出量
      const nearX = Math.max(c, Math.min(cx, c + 1));
      const nearY = Math.max(r, Math.min(cy, r + 1));
      const dist  = Math.hypot(nearX - cx, nearY - cy);
      if (dist <= range && dist < closestDist) {
        closestDist = dist;
        closestCell = { col: c, row: r };
      }
    }
  }
  return closestCell;
}

function _randomEdgeCell(size) {
  const edge = Math.floor(Math.random() * 4);
  const maxC = COLS - size;
  const maxR = ROWS - size;
  switch (edge) {
    case 0: return { col: Math.floor(Math.random() * (maxC + 1)), row: 0 };
    case 1: return { col: Math.floor(Math.random() * (maxC + 1)), row: maxR };
    case 2: return { col: 0,    row: Math.floor(Math.random() * (maxR + 1)) };
    case 3: return { col: maxC, row: Math.floor(Math.random() * (maxR + 1)) };
  }
}
