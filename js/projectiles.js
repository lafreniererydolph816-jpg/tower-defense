import { CELL } from './config.js';
import { damageMonster, getMonsters, knockbackMonster } from './monsters.js';

// ══════════════════════════════════════════════════════
//  弹道与特效配置
// ══════════════════════════════════════════════════════
const PROJ_CFG = {
  arrow_tower: {
    speed:     10,     // 格/秒
    hitRadius:  4,     // 到达判定半径（px）
    tailLen:   18,
    headSize:   7,
    color:    '#ffd43b',
    glow:     '#fab005',
    lineW:      2.5,
  },
  cannon_tower: {
    speed:      5,
    hitRadius:  8,
    ballR:      5,
    arcFactor:  0.26,
    color:    '#343a40',
    glow:     '#fd7e14',
    splashR:   20,     // 实际伤害半径 px（= 0.5 格）
    splashMaxR: 32,
    splashDur:  0.38,
  },
  // 重型炮台（heavy_cannon）：大溅射，低伤
  heavy_cannon: {
    speed:      5,
    hitRadius:  8,
    ballR:      7,
    arcFactor:  0.28,
    color:    '#1864ab',
    glow:     '#74c0fc',
    splashR:   60,     // 1.5 格 = 60px
    splashMaxR: 80,
    splashDur:  0.52,
  },
  // 高爆弹（high_explosive）：高伤慢速，对 boss/elite 额外倍率
  high_explosive: {
    speed:      5,
    hitRadius:  8,
    ballR:      6,
    arcFactor:  0.32,
    color:    '#e67700',
    glow:     '#ffd43b',
    splashR:   20,     // 和普通炮弹范围相同
    splashMaxR: 36,
    splashDur:  0.45,
  },
  // 重型弩箭
  heavy_bolt: {
    speed:     14 * 2 / 3,   // 原速度的 2/3
    halfWidth:  6,
    tailLen:   30,
    color:    '#74c0fc',
    glow:     '#228be6',
    lineW:     12,
  },
};

// 判断是否为炮弹系类型（AoE 命中逻辑）
function _isCannonType(type) {
  return type === 'cannon_tower' || type === 'heavy_cannon' || type === 'high_explosive';
}

// ── 内部状态 ──────────────────────────────────────────
const projectiles = [];
const effects     = [];   // 视觉特效

// ══════════════════════════════════════════════════════
//  公开 API
// ══════════════════════════════════════════════════════

/**
 * 发射一枚追踪弹道。
 * @param {string}   buildingType
 * @param {number}   fromCol
 * @param {number}   fromRow
 * @param {object}   target
 * @param {number}   damage
 * @param {number}   [fromPx]
 * @param {number}   [fromPy]
 * @param {Function} [onHit]     命中回调
 * @param {number}   [bossBonus] 对 boss/elite 的额外乘算倍率（默认 1）
 */
export function fireProjectile(buildingType, fromCol, fromRow, target, damage, fromPx, fromPy, onHit, bossBonus) {
  const cfg = PROJ_CFG[buildingType];
  if (!cfg) return;

  const sx = fromPx ?? (fromCol + 0.5) * CELL;
  const sy = fromPy ?? (fromRow + 0.5) * CELL;

  projectiles.push({
    type: buildingType,
    x: sx, y: sy,
    target,
    damage,
    cfg,
    initialDist: Math.max(Math.hypot(target.x - sx, target.y - sy), 1),
    dead:      false,
    onHit:     onHit    ?? null,
    bossBonus: bossBonus ?? 1,
  });
}

/**
 * 发射重型弩箭（直线穿透 + 击退）。
 */
export function fireHeavyBolt(fromX, fromY, dirX, dirY, damage, maxDist) {
  projectiles.push({
    type:     'heavy_bolt',
    x: fromX, y: fromY,
    dirX, dirY,
    distance: 0,
    maxDist,
    damage,
    cfg:      PROJ_CFG.heavy_bolt,
    hitSet:   new Set(),
    dead:     false,
  });
}

/**
 * 添加喷火器扇形视觉特效（由 combat.js 在每个 tick 调用）。
 * @param {number} cx        喷射点像素 X（格子中心）
 * @param {number} cy        喷射点像素 Y
 * @param {number} angle     方向角（弧度）
 * @param {number} rangePx   火焰半径（px）
 */
export function addFlameConeEffect(cx, cy, angle, rangePx) {
  effects.push({
    kind:      'flame_cone',
    cx, cy,
    angle,
    halfAngle: Math.PI / 6,   // 30°
    rangePx,
    life:    1,
    maxLife: 0.12,
  });
}

/**
 * 每帧推进所有弹道。
 */
export function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];

    // ── 重型弩箭 ─────────────────────────────────────
    if (p.type === 'heavy_bolt') {
      const step  = p.cfg.speed * CELL * dt;
      const prevX = p.x;
      const prevY = p.y;
      p.x        += p.dirX * step;
      p.y        += p.dirY * step;
      p.distance += step;

      const hw = p.cfg.halfWidth;
      for (const m of getMonsters()) {
        if (m.dead || m.reachedCore) continue;
        if (p.hitSet.has(m)) continue;
        if (_pointToSegDist(m.x, m.y, prevX, prevY, p.x, p.y) <= hw) {
          p.hitSet.add(m);
          damageMonster(m, p.damage, { showBuildingDamage: true });
          knockbackMonster(m, p.dirX, p.dirY);
        }
      }

      if (p.distance >= p.maxDist) projectiles.splice(i, 1);
      continue;
    }

    // ── 追踪弹道（箭 / 炮弹系） ──────────────────────
    if (p.target.dead || p.target.reachedCore) {
      projectiles.splice(i, 1);
      continue;
    }

    const tx   = p.target.x;
    const ty   = p.target.y;
    const dx   = tx - p.x;
    const dy   = ty - p.y;
    const dist = Math.hypot(dx, dy);
    const step = p.cfg.speed * CELL * dt;

    if (dist <= step + p.cfg.hitRadius) {
      // 命中
      if (_isCannonType(p.type)) {
        // ─ 炮弹系：范围伤害 ─────────────────────────
        const sr  = p.cfg.splashR;
        const sr2 = sr * sr;
        const hx  = p.x, hy = p.y;
        for (const m of getMonsters()) {
          if (m.dead || m.reachedCore) continue;
          const ddx = m.x - hx, ddy = m.y - hy;
          if (ddx * ddx + ddy * ddy <= sr2) {
            const isBossLike = m.type === 'boss' || m.type === 'elite';
            const finalDmg   = isBossLike ? p.damage * (p.bossBonus ?? 1) : p.damage;
            damageMonster(m, finalDmg, { showBuildingDamage: true });
          }
        }
        effects.push({
          kind:    'splash',
          x: hx, y: hy,
          life:    p.cfg.splashDur,
          maxLife: p.cfg.splashDur,
          maxR:    p.cfg.splashMaxR,
          color:   p.cfg.glow,
        });
      } else {
        // ─ 单体伤害（箭塔等） ────────────────────────
        damageMonster(p.target, p.damage, { showBuildingDamage: true });
        p.onHit?.();
      }
      projectiles.splice(i, 1);
    } else {
      p.x += (dx / dist) * step;
      p.y += (dy / dist) * step;
    }
  }

  // 更新视觉特效
  for (let i = effects.length - 1; i >= 0; i--) {
    effects[i].life -= dt / (effects[i].maxLife || 0.3);
    if (effects[i].life <= 0) effects.splice(i, 1);
  }
}

export function getProjectiles() { return projectiles; }
export function getEffects()     { return effects; }

export function clearProjectiles() {
  projectiles.length = 0;
  effects.length     = 0;
}

// ══════════════════════════════════════════════════════
//  绘制辅助
// ══════════════════════════════════════════════════════

export function drawProjectiles(ctx) {
  for (const e of effects) {
    _drawEffect(ctx, e);
  }

  for (const p of projectiles) {
    if (p.type === 'arrow_tower')               _drawArrow(ctx, p);
    if (_isCannonType(p.type))                  _drawCannonball(ctx, p);
    if (p.type === 'heavy_bolt')                _drawHeavyBolt(ctx, p);
  }
}

// ── 普通箭矢 ─────────────────────────────────────────

function _drawArrow(ctx, p) {
  const tx   = p.target.x;
  const ty   = p.target.y;
  const dist = Math.hypot(tx - p.x, ty - p.y);
  if (dist < 0.01) return;

  const cfg = p.cfg;
  const nx  = (tx - p.x) / dist;
  const ny  = (ty - p.y) / dist;
  const px  = -ny;
  const py  =  nx;

  const tailX = p.x - nx * cfg.tailLen;
  const tailY = p.y - ny * cfg.tailLen;

  ctx.save();
  ctx.shadowColor = cfg.glow;
  ctx.shadowBlur  = 7;
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth   = cfg.lineW;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(p.x, p.y);
  ctx.stroke();

  ctx.shadowBlur = 4;
  ctx.fillStyle  = cfg.color;
  ctx.beginPath();
  ctx.moveTo(p.x + nx * cfg.headSize, p.y + ny * cfg.headSize);
  ctx.lineTo(p.x - nx * cfg.headSize * 0.7 + px * cfg.headSize * 0.55,
             p.y - ny * cfg.headSize * 0.7 + py * cfg.headSize * 0.55);
  ctx.lineTo(p.x - nx * cfg.headSize * 0.7 - px * cfg.headSize * 0.55,
             p.y - ny * cfg.headSize * 0.7 - py * cfg.headSize * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ── 重型弩箭 ─────────────────────────────────────────

function _drawHeavyBolt(ctx, p) {
  const cfg   = p.cfg;
  const tailX = p.x - p.dirX * cfg.tailLen;
  const tailY = p.y - p.dirY * cfg.tailLen;

  ctx.save();
  ctx.shadowColor = cfg.glow;
  ctx.shadowBlur  = 16;
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth   = cfg.lineW;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(p.x, p.y);
  ctx.stroke();

  ctx.shadowBlur  = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth   = cfg.lineW * 0.28;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.restore();
}

// ── 炮弹（弧线抛射，兼容三种炮弹类型） ──────────────

function _drawCannonball(ctx, p) {
  const cfg      = p.cfg;
  const tx       = p.target.x;
  const ty       = p.target.y;
  const dist     = Math.hypot(tx - p.x, ty - p.y);
  const progress = 1 - dist / p.initialDist;
  const arcY     = Math.sin(progress * Math.PI) * p.initialDist * cfg.arcFactor;
  const vx       = p.x;
  const vy       = p.y - arcY;

  ctx.save();
  ctx.shadowColor  = cfg.glow;
  ctx.shadowBlur   = 14;
  ctx.globalAlpha  = 0.65;
  ctx.fillStyle    = cfg.glow;
  ctx.beginPath();
  ctx.arc(vx, vy, cfg.ballR + 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.shadowBlur  = 6;
  ctx.fillStyle   = cfg.color;
  ctx.beginPath();
  ctx.arc(vx, vy, cfg.ballR, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur  = 0;
  ctx.globalAlpha = 0.35;
  ctx.fillStyle   = '#ffffff';
  ctx.beginPath();
  ctx.arc(vx - cfg.ballR * 0.3, vy - cfg.ballR * 0.35, cfg.ballR * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ── 特效 ─────────────────────────────────────────────

function _drawEffect(ctx, e) {
  if (e.kind === 'splash') {
    const t     = 1 - e.life;
    const r     = e.maxR * Math.sqrt(t);
    const alpha = e.life * 0.8;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = e.color;
    ctx.lineWidth   = 3 * e.life + 0.5;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    ctx.stroke();

    if (t < 0.4) {
      ctx.globalAlpha = (0.4 - t) * 0.5;
      ctx.fillStyle   = e.color;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (e.kind === 'flame_cone') {
    const prog  = 1 - e.life;     // 0→1 随时间推进
    const alpha = e.life;
    const r     = e.rangePx * (0.6 + prog * 0.4);

    ctx.save();
    ctx.globalAlpha = alpha * 0.45;
    // 外层橙色锥形
    ctx.fillStyle = '#ff7700';
    ctx.beginPath();
    ctx.moveTo(e.cx, e.cy);
    ctx.arc(e.cx, e.cy, r, e.angle - e.halfAngle, e.angle + e.halfAngle);
    ctx.closePath();
    ctx.fill();

    // 内层亮黄芯
    ctx.globalAlpha = alpha * 0.25;
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.moveTo(e.cx, e.cy);
    ctx.arc(e.cx, e.cy, r * 0.5, e.angle - e.halfAngle * 0.6, e.angle + e.halfAngle * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
}

// ── 辅助：点到线段的最短距离 ─────────────────────────

function _pointToSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-10) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
