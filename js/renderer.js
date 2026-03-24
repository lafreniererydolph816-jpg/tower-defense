import { COLS, ROWS, CELL, CORE_COL, CORE_ROW } from './config.js';
import { getBuilding, isCore, getCellHp, getCellMaxHp, isObstacle } from './map.js';
import { BUILDINGS } from './buildings.js';
import { getTransform } from './camera.js';
import { getMonsters } from './monsters.js';
import { getWorkers, isForceRepairMode, getPendingForce, REPAIR_RANGE } from './workers.js';
import { getCoreHp, getCoreMaxHp } from './core.js';
import { getBuildingPriority, getCellAttackPriority } from './combat.js';
import { drawProjectiles } from './projectiles.js';
import { drawFX, getTowerFlash } from './fx.js';

let canvas       = null;
let ctx          = null;
let selectedCell = null; // { col, row } | null

export function initRenderer(canvasEl) {
  canvas = canvasEl;
  ctx    = canvas.getContext('2d');
}

export function setSelectedCell(col, row) {
  selectedCell = { col, row };
}

export function clearSelectedCell() {
  selectedCell = null;
}

export function draw() {
  const { offsetX, offsetY, scale } = getTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  const totalW = COLS * CELL;
  const totalH = ROWS * CELL;

  // 地图背景
  ctx.fillStyle = '#16213e';
  ctx.fillRect(0, 0, totalW, totalH);

  // 绘制格子
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const x = col * CELL;
      const y = row * CELL;

      if (isCore(col, row)) {
        _drawCoreCell(x, y);
      } else if (isObstacle(col, row)) {
        _drawObstacleCell(x, y);
      } else {
        const b = getBuilding(col, row);
        if (!b) {
          _drawEmptyCell(x, y);
        } else if (b.type === 'wall') {
          _drawWallCell(x, y, b.instances[0]);
        } else {
          _drawBuildingCell(x, y, b, col, row);
        }
      }
    }
  }

  // 网格线
  ctx.strokeStyle = 'rgba(100, 160, 255, 0.18)';
  ctx.lineWidth   = 0.8;
  ctx.beginPath();
  for (let col = 0; col <= COLS; col++) {
    ctx.moveTo(col * CELL, 0);
    ctx.lineTo(col * CELL, totalH);
  }
  for (let row = 0; row <= ROWS; row++) {
    ctx.moveTo(0, row * CELL);
    ctx.lineTo(totalW, row * CELL);
  }
  ctx.stroke();

  // 地图边框
  ctx.strokeStyle = 'rgba(100, 160, 255, 0.5)';
  ctx.lineWidth   = 2;
  ctx.strokeRect(0, 0, totalW, totalH);

  // 攻击范围圈（仅对选中的攻击建筑）
  if (selectedCell) {
    const sb = getBuilding(selectedCell.col, selectedCell.row);
    if (sb) {
      const sc = BUILDINGS[sb.type];
      if (sc && sc.attackRange > 0) {
        _drawAttackRange(selectedCell.col, selectedCell.row, sc.attackRange);
      }
    }
    _drawSelectionOverlay(selectedCell.col * CELL, selectedCell.row * CELL);
  }


  // 强制修理范围高亮（在建筑之上、怪物之下）
  if (isForceRepairMode()) {
    const pf = getPendingForce();
    if (pf) _drawForceRepairRange(pf.hutCol, pf.hutRow);
  }

  // 怪物层
  for (const m of getMonsters()) {
    _drawMonster(m);
  }

  // 攻击特效层（碎片/闪光，叠在怪物之上）
  drawFX(ctx);

  // 工人层
  for (const w of getWorkers()) {
    _drawWorker(w);
  }

  // 弹道层（在怪物上方）
  drawProjectiles(ctx);

  ctx.restore();
}

// ── 格子绘制 ──────────────────────────────────────────

function _drawCoreCell(x, y) {
  const cx = x + CELL / 2;
  const cy = y + CELL / 2;
  const hp = getCoreHp();
  const maxHp = getCoreMaxHp();
  const hpRatio = maxHp > 0 ? hp / maxHp : 1;

  // ── 背景底色 ───────────────────────────────────
  ctx.fillStyle = '#0d2a4a';
  ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);

  // ── 外发光晕（HP越低越偏红） ───────────────────
  const glowColor = hpRatio > 0.5 ? '#1c4f8a' : hpRatio > 0.25 ? '#5c3010' : '#6b1010';
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle   = glowColor;
  ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
  ctx.restore();

  // ── 径向渐变核心面 ─────────────────────────────
  const coreColor0 = hpRatio > 0.5 ? '#a5d8ff' : hpRatio > 0.25 ? '#ffa94d' : '#ff6b6b';
  const coreColor1 = hpRatio > 0.5 ? '#1971c2' : hpRatio > 0.25 ? '#7c3c00' : '#7c0000';
  const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, CELL * 0.44);
  grad.addColorStop(0,   coreColor0);
  grad.addColorStop(0.5, coreColor1);
  grad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);

  ctx.save();
  ctx.translate(cx, cy);

  // ── 八条辐射光芒 ──────────────────────────────
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth   = 1;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * CELL * 0.12, Math.sin(angle) * CELL * 0.12);
    ctx.lineTo(Math.cos(angle) * CELL * 0.44, Math.sin(angle) * CELL * 0.44);
    ctx.stroke();
  }

  // ── 内层六边形能量环 ──────────────────────────
  const hexR = CELL * 0.30;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth   = 1.0;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
    const hx = Math.cos(a) * hexR;
    const hy = Math.sin(a) * hexR;
    i === 0 ? ctx.moveTo(hx, hy) : ctx.lineTo(hx, hy);
  }
  ctx.closePath();
  ctx.stroke();

  // ── 六芒形中央符号（两个等边三角形） ──────────
  const starR = CELL * 0.15;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth   = 1.8;
  ctx.lineCap     = 'round';
  ctx.lineJoin    = 'round';
  // 上三角
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
    const sx = Math.cos(a) * starR, sy = Math.sin(a) * starR;
    i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.stroke();
  // 下三角（旋转 180°）
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const sx = Math.cos(a) * starR, sy = Math.sin(a) * starR;
    i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.stroke();

  // ── 四角 L 形装饰框 ───────────────────────────
  const arm   = CELL * 0.18;
  const inset = CELL * 0.44;
  const corners = [
    [-inset, -inset,  arm,  0,   0,  arm],   // 左上
    [ inset, -inset, -arm,  0,   0,  arm],   // 右上
    [-inset,  inset,  arm,  0,   0, -arm],   // 左下
    [ inset,  inset, -arm,  0,   0, -arm],   // 右下
  ];
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth   = 1.5;
  ctx.lineCap     = 'round';
  for (const [ox, oy, dx1, dy1, dx2, dy2] of corners) {
    ctx.beginPath();
    ctx.moveTo(ox + dx1, oy + dy1);
    ctx.lineTo(ox, oy);
    ctx.lineTo(ox + dx2, oy + dy2);
    ctx.stroke();
  }

  ctx.restore();

  // ── 外边框 ────────────────────────────────────
  ctx.strokeStyle = hpRatio > 0.5 ? 'rgba(116,192,252,0.5)' : hpRatio > 0.25 ? 'rgba(255,149,77,0.5)' : 'rgba(255,80,80,0.5)';
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(x + 2, y + 2, CELL - 4, CELL - 4);

  // ── 核心血量条 ────────────────────────────────
  _drawHpBar(x + 2, y + CELL - 7, CELL - 4, 4, hp, maxHp);
}

function _drawEmptyCell(x, y) {
  ctx.fillStyle = '#0f3460';
  ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
}

// ── 天然障碍物（岩石） ────────────────────────────────

function _drawObstacleCell(x, y) {
  const pad = 1;
  const s   = CELL - pad * 2;
  const cx  = x + pad + s / 2;
  const cy  = y + pad + s / 2;

  // 基底色：深暗棕灰
  ctx.fillStyle = '#1e1c28';
  ctx.fillRect(x + pad, y + pad, s, s);

  // 顶光渐变：左上亮 → 右下暗
  const grad = ctx.createLinearGradient(x, y, x + CELL, y + CELL);
  grad.addColorStop(0,   'rgba(75, 70, 100, 0.55)');
  grad.addColorStop(0.5, 'rgba(50, 48,  72, 0.20)');
  grad.addColorStop(1,   'rgba( 8,  8,  12, 0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(x + pad, y + pad, s, s);

  // 边框：暗紫灰
  ctx.strokeStyle = '#38354f';
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(x + pad, y + pad, s, s);

  // 高光椭圆（左上角 — 模拟光源）
  ctx.fillStyle = 'rgba(90, 88, 130, 0.30)';
  ctx.beginPath();
  ctx.ellipse(x + pad + s * 0.30, y + pad + s * 0.28, s * 0.22, s * 0.17, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // 裂纹线（位置基于格子坐标确保每格纹理一致）
  const seed = (cx * 7 + cy * 13) & 0xffff;
  ctx.strokeStyle = 'rgba(100, 95, 140, 0.28)';
  ctx.lineWidth   = 0.8;
  ctx.beginPath();
  const px = ((seed * 1103) & 0xff) / 255;
  const py = ((seed *  997) & 0xff) / 255;
  ctx.moveTo(x + pad + s * (0.15 + px * 0.2),  y + pad + s * (0.10 + py * 0.15));
  ctx.lineTo(x + pad + s * (0.55 + px * 0.25), y + pad + s * (0.60 + py * 0.20));
  ctx.moveTo(x + pad + s * (0.50 + py * 0.2),  y + pad + s * (0.15 + px * 0.1));
  ctx.lineTo(x + pad + s * (0.85 + py * 0.1),  y + pad + s * (0.50 + px * 0.2));
  ctx.stroke();
}

// ── 围墙（整格，砖砌外观） ────────────────────────────

function _drawWallCell(x, y, inst) {
  const b   = BUILDINGS['wall'];
  const pad = 2;
  const wx  = x + pad;
  const wy  = y + pad;
  const ww  = CELL - pad * 2;
  const wh  = CELL - pad * 2;

  // ── 底面：基础石色 ─────────────────────────────
  ctx.fillStyle = b.color;
  ctx.beginPath();
  ctx.roundRect(wx, wy, ww, wh, 3);
  ctx.fill();

  // ── 砖缝纹路（3 行，错缝砌法） ─────────────────
  const rows      = 3;
  const rowH      = wh / rows;
  const mortarW   = 1.0;
  const mortarCol = 'rgba(0,0,0,0.30)';
  const brickGlow = 'rgba(255,255,255,0.06)'; // 砖面微高光

  for (let r = 0; r < rows; r++) {
    const ry1 = wy + r * rowH;
    const ry2 = ry1 + rowH;
    const offset = (r % 2 === 0) ? 0 : ww * 0.5; // 错缝偏移

    // 砖内微高光（每块砖上半部分略亮）
    ctx.fillStyle = brickGlow;
    ctx.fillRect(wx, ry1 + 1, ww, rowH * 0.45);

    // 水平砂浆缝（行间）
    if (r > 0) {
      ctx.fillStyle = mortarCol;
      ctx.fillRect(wx, ry1 - mortarW / 2, ww, mortarW + 0.5);
    }

    // 竖向砂浆缝（每行 2 条，错缝）
    ctx.fillStyle = mortarCol;
    for (let col = 1; col <= 2; col++) {
      const vx = wx + ((offset + col * ww / 2) % ww);
      ctx.fillRect(vx - mortarW / 2, ry1, mortarW, rowH);
    }
  }

  // ── 外边框 ────────────────────────────────────
  ctx.strokeStyle = b.border;
  ctx.lineWidth   = 1.5;
  ctx.beginPath();
  ctx.roundRect(wx, wy, ww, wh, 3);
  ctx.stroke();

  // ── 顶面高光（3D 感） ─────────────────────────
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  ctx.fillRect(wx, wy, ww, 2.5);

  // ── 右侧 / 底部暗影（3D 感） ──────────────────
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(wx + ww - 2.5, wy + 2.5, 2.5, wh - 2.5); // 右
  ctx.fillRect(wx,            wy + wh - 2.5, ww, 2.5);   // 底

  // ── 血量条 ────────────────────────────────────
  if (inst) _drawHpBar(wx, wy + wh - 4, ww, 4, inst.hp, inst.maxHp);
}

// 四象限相对偏移：[象限索引] → {qx, qy}（格子局部坐标，单位：格）
const QUAD = [
  { qx: 0,   qy: 0   },   // 0 左上
  { qx: 0.5, qy: 0   },   // 1 右上
  { qx: 0,   qy: 0.5 },   // 2 左下
  { qx: 0.5, qy: 0.5 },   // 3 右下
];
const QSIZE   = CELL / 2;          // 每个象限边长（像素）
const QPAD    = QSIZE * 0.1;       // 象限内边距
const QINNER  = QSIZE - QPAD * 2;  // 建筑绘制尺寸

function _drawBuildingCell(x, y, cell, col, row) {
  const b = BUILDINGS[cell.type];
  if (!b) return _drawEmptyCell(x, y);

  // ── 格子底色 ──────────────────────────────────────
  ctx.fillStyle = 'rgba(15, 52, 96, 0.6)';
  ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);

  // ── 绘制各象限 ──────────────────────────────────
  for (let qi = 0; qi < 4; qi++) {
    const { qx, qy } = QUAD[qi];
    const qpx = x + qx * CELL;
    const qpy = y + qy * CELL;

    if (qi < cell.instances.length) {
      _drawInstance(qpx, qpy, b, cell.instances[qi], cell.type, col, row);
    } else {
      _drawEmptySlot(qpx, qpy);
    }
  }

  // ── 实例数量徽标 ────────────────────────────────
  const cnt = cell.instances.length;
  if (cnt > 1) {
    ctx.save();
    ctx.fillStyle    = 'rgba(0,0,0,0.62)';
    ctx.strokeStyle  = 'rgba(180,220,255,0.35)';
    ctx.lineWidth    = 0.8;
    const bx = x + CELL - 13, by = y + 3, bw = 10, bh = 10;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle    = '#c8deff';
    ctx.font         = `bold ${8}px Segoe UI`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cnt, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.restore();
  }
}

function _drawInstance(qpx, qpy, cfg, inst, type, col, row) {
  const bx = qpx + QPAD;
  const by = qpy + QPAD;
  const bs = QINNER;

  // ── 背景色块 ───────────────────────────────────────
  ctx.fillStyle   = cfg.color;
  ctx.strokeStyle = cfg.border;
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, bs, bs, 3);
  ctx.fill();
  ctx.stroke();

  // ── 建筑图标图形 ────────────────────────────────────
  _drawBuildingIcon(type, bx, by, bs);

  // ── 攻击闪光光晕 ────────────────────────────────────
  const flash = getTowerFlash(col, row);
  if (flash && flash.ratio > 0) {
    ctx.save();
    const r = flash.ratio;
    ctx.shadowColor = flash.color;
    ctx.shadowBlur  = 16 * r;
    ctx.globalAlpha = r * 0.9;
    ctx.strokeStyle = flash.color;
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx - 1, by - 1, bs + 2, bs + 2, 4);
    ctx.stroke();
    // 内部淡色填充
    ctx.globalAlpha = r * 0.18;
    ctx.fillStyle   = flash.color;
    ctx.beginPath();
    ctx.roundRect(bx, by, bs, bs, 3);
    ctx.fill();
    ctx.restore();
  }

  // ── 血量条（紧贴底部） ─────────────────────────────
  _drawHpBar(bx, by + bs - 3, bs, 3, inst.hp, inst.maxHp);
}

// ── 建筑图标绘制（叠加在底色之上）────────────────────────
// bx/by: 绘制区域左上角（像素）  bs: 绘制尺寸（像素）
function _drawBuildingIcon(type, bx, by, bs) {
  const cx = bx + bs / 2;
  const cy = by + bs / 2;

  switch (type) {
    case 'arrow_tower': {
      // 城堡塔楼：两侧城垛 + 中央箭孔
      const tw   = bs * 0.54;
      const tx   = cx - tw / 2;
      const topY = by + bs * 0.14;
      const th   = bs * 0.70;
      const cw   = tw * 0.33; // 城垛宽
      const ch   = th * 0.22; // 城垛高
      // 塔体主面（带左侧高光）
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(tx, topY + ch, tw, th - ch);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(tx, topY + ch, tw * 0.15, th - ch);
      // 左城垛
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(tx, topY, cw, ch + 1);
      // 右城垛
      ctx.fillRect(tx + tw - cw, topY, cw, ch + 1);
      // 箭孔（暗色竖条）
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(cx - bs * 0.04, topY + ch + bs * 0.08, bs * 0.08, th * 0.44);
      break;
    }

    case 'cannon_tower': {
      // 圆形堡垒底盘 + 斜向炮管
      const baseCx = cx - bs * 0.08;
      const baseCy = cy + bs * 0.06;
      const r      = bs * 0.30;
      // 底盘暗影
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath();
      ctx.arc(baseCx, baseCy, r, 0, Math.PI * 2);
      ctx.fill();
      // 底盘亮面
      ctx.fillStyle = 'rgba(255,255,255,0.11)';
      ctx.beginPath();
      ctx.arc(baseCx, baseCy, r, 0, Math.PI * 2);
      ctx.fill();
      // 顶部高光弧
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(baseCx - r * 0.22, baseCy - r * 0.26, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      // 炮管（右上方斜 30°）
      ctx.save();
      ctx.translate(baseCx, baseCy);
      ctx.rotate(-Math.PI / 6);
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(0, -bs * 0.085, bs * 0.44, bs * 0.17);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, -bs * 0.085, bs * 0.44, bs * 0.07);
      ctx.restore();
      // 炮口圆
      const mAngle = -Math.PI / 6;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.arc(
        baseCx + Math.cos(mAngle) * bs * 0.43,
        baseCy + Math.sin(mAngle) * bs * 0.43,
        bs * 0.10, 0, Math.PI * 2,
      );
      ctx.fill();
      break;
    }

    case 'gold_mine': {
      // 金币（圆形，带高光斑）
      const r = bs * 0.33;
      // 外圈暗环（铸币质感）
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(cx, cy + bs * 0.04, r, 0, Math.PI * 2);
      ctx.fill();
      // 内圆亮面
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.beginPath();
      ctx.arc(cx, cy + bs * 0.04, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      // 竖纹（$简化）
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(cx - bs * 0.04, cy + bs * 0.04 - r * 0.72, bs * 0.08, r * 1.44);
      // 左上高光斑
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.28, cy - r * 0.12, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'lumber_mill': {
      // 树冠（三角形）+ 树干
      const trunkW = bs * 0.18;
      const trunkH = bs * 0.28;
      const trunkY = by + bs * 0.70;
      // 树干
      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.fillRect(cx - trunkW / 2, trunkY, trunkW, trunkH);
      // 树冠大三角
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.beginPath();
      ctx.moveTo(cx,           by + bs * 0.10);
      ctx.lineTo(bx + bs * 0.08, trunkY + bs * 0.04);
      ctx.lineTo(bx + bs * 0.92, trunkY + bs * 0.04);
      ctx.closePath();
      ctx.fill();
      // 内层高亮小三角（上半部分）
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      const midY = by + bs * 0.10 + (trunkY - by - bs * 0.10) * 0.45;
      ctx.beginPath();
      ctx.moveTo(cx,       by + bs * 0.10);
      ctx.lineTo(cx - bs * 0.22, midY);
      ctx.lineTo(cx + bs * 0.22, midY);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'worker_hut': {
      // 墙体 + 三角屋顶 + 小门
      const wallW = bs * 0.64;
      const wallH = bs * 0.36;
      const wallX = cx - wallW / 2;
      const wallY = by + bs * 0.53;
      // 墙体
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(wallX, wallY, wallW, wallH);
      // 墙体左侧高光
      ctx.fillStyle = 'rgba(255,255,255,0.11)';
      ctx.fillRect(wallX, wallY, wallW * 0.18, wallH);
      // 门洞（暗矩形）
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      const dw = wallW * 0.22, dh = wallH * 0.55;
      ctx.fillRect(cx - dw / 2, wallY + wallH - dh, dw, dh);
      // 三角屋顶
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(cx,                by + bs * 0.12);
      ctx.lineTo(wallX - bs * 0.04, wallY + bs * 0.04);
      ctx.lineTo(wallX + wallW + bs * 0.04, wallY + bs * 0.04);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'wall': {
      // 砖缝纹路（横向 2 条 + 竖向错缝）
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      // 横缝
      ctx.fillRect(bx,        by + bs * 0.33, bs, 1.2);
      ctx.fillRect(bx,        by + bs * 0.67, bs, 1.2);
      // 竖缝（上行居中，中行偏左，下行居中偏右）
      ctx.fillRect(bx + bs * 0.50, by,             1.2, bs * 0.33);
      ctx.fillRect(bx + bs * 0.25, by + bs * 0.33, 1.2, bs * 0.34);
      ctx.fillRect(bx + bs * 0.75, by + bs * 0.33, 1.2, bs * 0.34);
      ctx.fillRect(bx + bs * 0.50, by + bs * 0.67, 1.2, bs * 0.33);
      break;
    }

    default:
      break;
  }
}

function _drawEmptySlot(qpx, qpy) {
  ctx.strokeStyle = 'rgba(100,160,255,0.08)';
  ctx.lineWidth   = 0.8;
  ctx.setLineDash([2, 3]);
  ctx.strokeRect(qpx + QPAD, qpy + QPAD, QINNER, QINNER);
  ctx.setLineDash([]);
}

// ── 选中框 ────────────────────────────────────────────

function _drawSelectionOverlay(x, y) {
  ctx.fillStyle = 'rgba(140, 220, 255, 0.12)';
  ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);

  const arm   = 8;
  const inset = 3;
  const corners = [
    [x + inset,        y + inset,        x + inset + arm,        y + inset,        x + inset,        y + inset + arm],
    [x + CELL - inset, y + inset,        x + CELL - inset - arm, y + inset,        x + CELL - inset, y + inset + arm],
    [x + inset,        y + CELL - inset, x + inset + arm,        y + CELL - inset, x + inset,        y + CELL - inset - arm],
    [x + CELL - inset, y + CELL - inset, x + CELL - inset - arm, y + CELL - inset, x + CELL - inset, y + CELL - inset - arm],
  ];

  ctx.strokeStyle = 'rgba(180, 235, 255, 0.95)';
  ctx.lineWidth   = 2;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  for (const [ox, oy, hx, hy, vx, vy] of corners) {
    ctx.moveTo(hx, hy); ctx.lineTo(ox, oy); ctx.lineTo(vx, vy);
  }
  ctx.stroke();
}

// ── 怪物绘制 ──────────────────────────────────────────

function _drawMonster(m) {
  const sizePx = m.size * CELL;

  // 普通怪物半径：0.11 格
  const normalR = CELL * 0.11;

  // ── 攻击前扑动画偏移 ─────────────────────────────────
  // 使用 sin 曲线：从0冲出→峰值→回到0，给人"撞击"感。
  let slamOffX = 0;
  let slamOffY = 0;
  if (m.attackAnimT > 0 && m.attackAnimMaxT > 0) {
    const progress = 1 - m.attackAnimT / m.attackAnimMaxT; // 0→1
    const bump     = Math.sin(progress * Math.PI);          // 0→1→0
    const maxOff   = m.type === 'boss' ? 10 : m.type === 'elite' ? 7 : 5;
    slamOffX = m.attackAnimDirX * bump * maxOff;
    slamOffY = m.attackAnimDirY * bump * maxOff;
  }

  // 整体平移 slam 偏移量（含身体与HP条），不改变 m.x/m.y 原始值
  ctx.save();
  ctx.translate(slamOffX, slamOffY);

  if (m.type === 'normal') {
    ctx.fillStyle   = m.color;
    ctx.strokeStyle = m.borderColor;
    ctx.lineWidth   = 1.2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, normalR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle   = '#ffffff';
    ctx.beginPath();
    ctx.arc(m.x - normalR * 0.28, m.y - normalR * 0.32, normalR * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (m.type === 'elite') {
    const er = CELL * 0.14;
    const v = m.eliteVariant;
    ctx.fillStyle   = m.color;
    ctx.strokeStyle = m.borderColor;
    ctx.lineWidth   = 2;

    if (v === 'tank') {
      const w = er * 2.2;
      ctx.beginPath();
      ctx.roundRect(m.x - w / 2, m.y - w / 2, w, w, 4);
      ctx.fill();
      ctx.stroke();
    } else if (v === 'summoner') {
      ctx.beginPath();
      ctx.arc(m.x, m.y, er, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(m.x, m.y, er * 1.45, 0, Math.PI * 2);
      ctx.stroke();
    } else if (v === 'assassin') {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.rect(-er * 1.1, -er * 1.1, er * 2.2, er * 2.2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      const w = er * 2;
      ctx.beginPath();
      ctx.roundRect(m.x - w / 2, m.y - w / 2, w, w, 6);
      ctx.fill();
      ctx.stroke();
    }

    if (m.eliteLabel) {
      ctx.fillStyle    = 'rgba(255,255,255,0.95)';
      ctx.font         = `bold ${CELL * 0.38}px Segoe UI`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.eliteLabel, m.x, m.y);
    }
  } else {
    // Boss：攻击峰值时额外放大 + 加白色描边闪烁
    const visualSz = sizePx * 0.375;
    let bossScale = 1;
    if (m.attackAnimT > 0 && m.attackAnimMaxT > 0) {
      const prog = 1 - m.attackAnimT / m.attackAnimMaxT;
      bossScale  = 1 + Math.sin(prog * Math.PI) * 0.14;
    }
    const vSz = visualSz * bossScale;
    const vl  = m.x - vSz / 2;
    const vt  = m.y - vSz / 2;

    ctx.fillStyle   = m.color;
    ctx.strokeStyle = bossScale > 1.04 ? '#ffffff' : m.borderColor;
    ctx.lineWidth   = bossScale > 1.04 ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(vl, vt, vSz, vSz, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle    = 'rgba(255,255,255,0.9)';
    ctx.font         = `bold ${CELL * 0.52}px Segoe UI`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', m.x, m.y);
  }

  const barW =
    m.type === 'normal'
      ? normalR * 2.4
      : m.type === 'elite'
        ? CELL * 0.42
        : sizePx * 0.75;
  const barLeft = m.x - barW / 2;
  const barTop =
    m.type === 'normal'
      ? m.y - normalR - 6
      : m.type === 'elite'
        ? m.y - CELL * 0.22 - 6
        : m.y - sizePx * 0.75 / 2 - 6;
  _drawHpBar(barLeft, barTop, barW, 3, m.hp, m.maxHp);

  ctx.restore(); // 恢复 slam 偏移
}

// ── 攻击范围可视化 ─────────────────────────────────────

/**
 * 在选中的攻击建筑周围绘制攻击范围圆圈。
 * 根据建筑的优先级用不同颜色区分（蓝=普通优先，橙=Boss优先）。
 */
function _drawAttackRange(col, row, range) {
  const cx = (col + 0.5) * CELL;
  const cy = (row + 0.5) * CELL;
  const r  = range * CELL;
  const b  = getBuilding(col, row);
  const cellPrio = b ? getCellAttackPriority(col, row) : null;
  const prio = cellPrio || (b ? getBuildingPriority(b.type) : 'normal');
  const baseColor = prio === 'boss' ? '255,165,80' : '100,200,255';

  ctx.save();
  // 填充区
  ctx.globalAlpha = 0.07;
  ctx.fillStyle   = `rgb(${baseColor})`;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  // 边框
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = `rgb(${baseColor})`;
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ── 工人 ─────────────────────────────────────────────

function _drawWorker(w) {
  const r = CELL * 0.11;

  // 主体圆（青绿色，与怪物区分）
  ctx.fillStyle   = '#20c997';
  ctx.strokeStyle = '#087f5b';
  ctx.lineWidth   = 1.2;
  ctx.beginPath();
  ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 高光
  ctx.save();
  ctx.globalAlpha = 0.30;
  ctx.fillStyle   = '#ffffff';
  ctx.beginPath();
  ctx.arc(w.x - r * 0.28, w.y - r * 0.30, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 修理中：外圈绿色脉冲
  if (w.state === 'repairing') {
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = '#69db7c';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.arc(w.x, w.y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

// ── 强制修理范围 ──────────────────────────────────────

function _drawForceRepairRange(hutCol, hutRow) {
  const x = (hutCol - REPAIR_RANGE) * CELL;
  const y = (hutRow - REPAIR_RANGE) * CELL;
  const size = (REPAIR_RANGE * 2 + 1) * CELL;

  ctx.save();
  // 填充
  ctx.fillStyle = 'rgba(32, 201, 151, 0.10)';
  ctx.fillRect(x, y, size, size);
  // 边框虚线
  ctx.strokeStyle = 'rgba(32, 201, 151, 0.65)';
  ctx.lineWidth   = 1.8;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x, y, size, size);
  ctx.setLineDash([]);
  // 提示文字
  ctx.fillStyle    = 'rgba(32, 201, 151, 0.85)';
  ctx.font         = `${Math.round(CELL * 0.28)}px "Microsoft YaHei",sans-serif`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('点击目标建筑', x + size / 2, y + 4);
  ctx.restore();
}

// ── 通用血量条 ────────────────────────────────────────

function _drawHpBar(x, y, w, h, hp, maxHp) {
  const ratio = Math.max(0, hp / maxHp);
  const color = ratio > 0.5 ? '#69db7c' : ratio > 0.25 ? '#ffa94d' : '#ff6b6b';

  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * ratio, h);
}
