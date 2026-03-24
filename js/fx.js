/**
 * fx.js — 轻量视觉特效系统（纯装饰，不影响游戏逻辑）
 *
 * 用法：
 *   addAttackFX(monsterType, targetCx, targetCy)      ← 怪物攻击命中时调用
 *   triggerTowerFlash(col, row, duration, color)       ← 防御塔开火时调用
 *   getTowerFlash(col, row)                            ← renderer 读取闪光状态
 *   addDamageNumber(x, y, value, opts?)                ← 建筑等对怪伤害飘字（世界坐标 px）
 *   updateFX(dt)                                       ← 每帧逻辑 tick
 *   drawFX(ctx)                                        ← 每帧渲染（在怪物层之上）
 *   resetFX()                                          ← 重开游戏时清空
 */

/** @type {Array<Object>} */
const fxList = [];

// ── 防御塔攻击闪光 ─────────────────────────────────────
// key = "col,row"  value = { t: 剩余时间(s), maxT: 初始时长, color }
const towerFlashMap = new Map();

// ── 颜色常量 ──────────────────────────────────────────
const DEBRIS_COLOR_BOSS   = ['#ff6b6b', '#ff8c42', '#ffd43b', '#ff4444'];
const DEBRIS_COLOR_ELITE  = ['#cc99ff', '#9b59b6', '#e040fb', '#b39ddb'];
const DEBRIS_COLOR_NORMAL = ['#ff8888', '#ffaaaa', '#ffcccc'];

// ── 公开 API ──────────────────────────────────────────

/**
 * 在建筑被攻击时生成撞击特效。
 * @param {'normal'|'elite'|'boss'} monsterType
 * @param {number} cx  目标建筑中心 X（像素）
 * @param {number} cy  目标建筑中心 Y（像素）
 */
export function addAttackFX(monsterType, cx, cy) {
  if (monsterType === 'boss') {
    _addFlash(cx, cy, 18, 0.18, '#ff9944');
    _addDebris(cx, cy, 10, 45, 95, 0.45, DEBRIS_COLOR_BOSS);
    _addCracks(cx, cy, 6, 22, '#cc3300');
  } else if (monsterType === 'elite') {
    _addFlash(cx, cy, 12, 0.14, '#cc88ff');
    _addDebris(cx, cy, 6, 35, 70, 0.35, DEBRIS_COLOR_ELITE);
  } else {
    // 普通怪：只做小闪光，无碎片
    _addFlash(cx, cy, 7, 0.10, '#ff8888');
  }
}

/**
 * 触发防御塔开火闪光（由 combat.js 在 fire 时调用）。
 * @param {number} col
 * @param {number} row
 * @param {number} duration  持续秒数
 * @param {string} color     CSS 颜色字符串
 */
/**
 * 在怪物位置显示伤害数字（世界像素坐标）。
 * @param {number} worldX
 * @param {number} worldY
 * @param {number} value
 * @param {{ kind?: 'execute' }} [opts]
 */
export function addDamageNumber(worldX, worldY, value, opts = {}) {
  const v = Math.round(value);
  if (!Number.isFinite(v) || v <= 0) return;
  const fs = v >= 1000 ? 15 : v >= 100 ? 14 : 13;
  const color = opts.kind === 'execute' ? '#ff8787' : '#ffe8a3';
  fxList.push({
    type:    'dmgNum',
    x:       worldX + (Math.random() - 0.5) * 14,
    y:       worldY + (Math.random() - 0.5) * 10,
    text:    String(v),
    vy:      -38 - Math.random() * 14,
    vx:      (Math.random() - 0.5) * 24,
    maxLife: opts.kind === 'execute' ? 1.05 : 0.88,
    life:    1,
    color,
    fontSize: fs,
  });
}

export function triggerTowerFlash(col, row, duration, color) {
  const key = `${col},${row}`;
  towerFlashMap.set(key, { t: duration, maxT: duration, color });
}

/**
 * 获取某格防御塔当前闪光状态。
 * @returns {{ ratio: number, color: string } | null}
 *   ratio：剩余比例 0~1（0 = 已结束），null = 无闪光
 */
export function getTowerFlash(col, row) {
  const entry = towerFlashMap.get(`${col},${row}`);
  if (!entry || entry.t <= 0) return null;
  return { ratio: entry.t / entry.maxT, color: entry.color };
}

export function updateFX(dt) {
  // 衰减塔闪光
  for (const [key, entry] of towerFlashMap) {
    entry.t -= dt;
    if (entry.t <= 0) towerFlashMap.delete(key);
  }

  for (let i = fxList.length - 1; i >= 0; i--) {
    const f = fxList[i];
    f.life -= dt / f.maxLife;

    if (f.type === 'debris') {
      f.x  += f.vx * dt;
      f.y  += f.vy * dt;
      f.vy += 120 * dt; // 重力
      f.rot += f.rotSpd * dt;
    } else if (f.type === 'crack') {
      // 静止，仅淡出
    } else if (f.type === 'dmgNum') {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += 22 * dt; // 略减速上浮
    }

    if (f.life <= 0) fxList.splice(i, 1);
  }
}

export function drawFX(ctx) {
  ctx.save();
  for (const f of fxList) {
    const a = Math.max(0, f.life);
    if (f.type === 'flash') {
      // 圆形扩散闪光
      const prog = 1 - f.life; // 0→1
      const r = f.baseR * (1 + prog * 1.2);
      ctx.save();
      ctx.globalAlpha = a * 0.55;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fillStyle = f.color;
      ctx.fill();
      ctx.restore();
    } else if (f.type === 'debris') {
      const s = f.size * (0.4 + a * 0.6); // 随生命缩小
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.fillStyle = f.color;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    } else if (f.type === 'crack') {
      ctx.save();
      ctx.globalAlpha = a * 0.6;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x + f.ex, f.y + f.ey);
      ctx.stroke();
      ctx.restore();
    } else if (f.type === 'dmgNum') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.font = `bold ${f.fontSize}px system-ui, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }
  ctx.restore();
}

export function resetFX() {
  fxList.length = 0;
  towerFlashMap.clear();
}

// ── 内部工厂 ──────────────────────────────────────────

function _addFlash(cx, cy, baseR, maxLife, color) {
  fxList.push({ type: 'flash', x: cx, y: cy, baseR, maxLife, life: 1, color });
}

function _addDebris(cx, cy, count, minSpd, maxSpd, maxLife, colors) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd   = minSpd + Math.random() * (maxSpd - minSpd);
    fxList.push({
      type:   'debris',
      x: cx + (Math.random() - 0.5) * 8,
      y: cy + (Math.random() - 0.5) * 8,
      vx:     Math.cos(angle) * spd,
      vy:     Math.sin(angle) * spd - 20, // 初速略上扬
      rot:    Math.random() * Math.PI * 2,
      rotSpd: (Math.random() - 0.5) * 8,
      size:   2.5 + Math.random() * 3.5,
      maxLife: maxLife * (0.7 + Math.random() * 0.6),
      life:   1,
      color:  colors[Math.floor(Math.random() * colors.length)],
    });
  }
}

/** Boss 专属：从建筑中心向外放射裂纹线段 */
function _addCracks(cx, cy, count, len, color) {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    fxList.push({
      type:    'crack',
      x: cx,
      y: cy,
      ex: Math.cos(angle) * (len * (0.6 + Math.random() * 0.8)),
      ey: Math.sin(angle) * (len * (0.6 + Math.random() * 0.8)),
      maxLife: 0.35,
      life:    1,
      color,
    });
  }
}
