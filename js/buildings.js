// ══════════════════════════════════════════════════════
//  建筑配置表（修改此处即可调整所有建筑属性）
// ══════════════════════════════════════════════════════
export const BUILDINGS = {
  gold_mine: {
    // ── 外观 ──────────────────────────────
    name:        '金矿',
    desc:        '每秒持续产生黄金',
    color:       '#fab005',
    border:      '#e67700',
    // ── 建造费用 ──────────────────────────
    cost:        { gold: 80, wood: 50 },
    // ── 数值 ──────────────────────────────
    hp:          150,   // 血量
    attackPower: 0,
    attackSpeed: 1.0,
    attackRange: 0,
    income:      8,     // 每秒产出黄金
  },
  lumber_mill: {
    name:        '伐木场',
    desc:        '每秒持续产生木材',
    color:       '#2f9e44',
    border:      '#1a6b2a',
    cost:        { gold: 50, wood: 80 },
    hp:          150,
    attackPower: 0,
    attackSpeed: 1.0,
    attackRange: 0,
    income:      8,     // 每秒产出木材
  },
  arrow_tower: {
    name:        '箭塔',
    desc:        '远程攻击，射速快',
    color:       '#ae3ec9',
    border:      '#7c2d9c',
    cost:        { gold: 100, wood: 60 },
    hp:          200,
    attackPower: 15,
    attackSpeed: 0.75,
    attackRange: 4,
  },
  cannon_tower: {
    name:        '炮塔',
    desc:        '高伤害，范围攻击（0.5格），攻速慢',
    color:       '#c92a2a',
    border:      '#8c1a1a',
    cost:        { gold: 180, wood: 120 },
    hp:          300,
    attackPower: 60,
    attackSpeed: 0.33,
    attackRange: 4,
    splashRadius: 0.5,   // 范围伤害半径（格）
  },
  wall: {
    name:        '围墙',
    desc:        '阻挡敌人前进',
    color:       '#868e96',
    border:      '#495057',
    cost:        { gold: 30, wood: 30 },
    hp:          500,
    attackPower: 0,
    attackSpeed: 1.0,
    attackRange: 0,
  },
  worker_hut: {
    name:        '工人小屋',
    desc:        '派遣工人自动修复范围内受损建筑',
    color:       '#0ca678',
    border:      '#087f5b',
    cost:        { gold: 120, wood: 100 },
    hp:          200,
    attackPower: 0,
    attackSpeed: 1.0,
    attackRange: 0,
    repairRange: 3,  // 工作范围（以小屋为中心的方形半径，格数）
  },
};

/**
 * 将建筑图标绘制到指定的 canvas 元素上。
 * @param {HTMLCanvasElement} canvasEl
 * @param {string} type
 * @param {number} size 图标尺寸（像素），默认 24
 */
export function drawBuildingIcon(canvasEl, type, size = 24) {
  const b = BUILDINGS[type];
  if (!b) return;
  const ctx = canvasEl.getContext('2d');
  canvasEl.width  = size;
  canvasEl.height = size;
  ctx.clearRect(0, 0, size, size);

  const pad = Math.max(2, size * 0.08);
  const s   = size - pad * 2;   // 内部尺寸
  const r   = Math.max(2, s * 0.20);
  const cx  = size / 2;
  const cy  = size / 2;

  // ── 渐变背景 ──────────────────────────────────────
  const grad = ctx.createLinearGradient(pad, pad, pad + s, pad + s);
  grad.addColorStop(0, _shade(b.color,  0.32));
  grad.addColorStop(1, _shade(b.color, -0.18));
  ctx.fillStyle   = grad;
  ctx.strokeStyle = b.border;
  ctx.lineWidth   = Math.max(1, size * 0.06);
  ctx.beginPath();
  ctx.roundRect(pad, pad, s, s, r);
  ctx.fill();
  ctx.stroke();

  // 裁剪到背景区域
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, s, s, r);
  ctx.clip();

  switch (type) {
    case 'gold_mine':    _iconGoldMine(ctx, cx, cy, s);    break;
    case 'lumber_mill':  _iconLumberMill(ctx, cx, cy, s);  break;
    case 'arrow_tower':  _iconArrowTower(ctx, cx, cy, s);  break;
    case 'cannon_tower': _iconCannonTower(ctx, cx, cy, s); break;
    case 'wall':         _iconWall(ctx, pad, pad, s);        break;
    case 'worker_hut':   _iconWorkerHut(ctx, cx, cy, s);    break;
  }
  ctx.restore();
}

// ── 颜色辅助 ──────────────────────────────────────────

/** 对 #rrggbb 颜色调亮（amt>0）或调暗（amt<0）。 */
function _shade(hex, amt) {
  const n = parseInt(hex.replace('#', ''), 16);
  let r = (n >> 16) & 0xff;
  let g = (n >>  8) & 0xff;
  let b =  n        & 0xff;
  if (amt > 0) {
    r = Math.round(r + (255 - r) * amt);
    g = Math.round(g + (255 - g) * amt);
    b = Math.round(b + (255 - b) * amt);
  } else {
    r = Math.round(r * (1 + amt));
    g = Math.round(g * (1 + amt));
    b = Math.round(b * (1 + amt));
  }
  return `rgb(${Math.min(255,r)},${Math.min(255,g)},${Math.min(255,b)})`;
}

// ── 各建筑图标绘制 ────────────────────────────────────

/** 金矿：金币 + 内圆环 + G 字 + 高光点 */
function _iconGoldMine(ctx, cx, cy, s) {
  const cr = s * 0.30;
  // 硬币外圈
  ctx.fillStyle   = 'rgba(255,255,255,0.22)';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth   = Math.max(1, s * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy, cr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 内圆环
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth   = Math.max(0.5, s * 0.04);
  ctx.beginPath();
  ctx.arc(cx, cy, cr * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  // G 字母
  ctx.fillStyle    = 'rgba(255,255,255,0.95)';
  ctx.font         = `bold ${Math.round(s * 0.30)}px "Segoe UI",sans-serif`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('G', cx, cy + 0.5);
  // 高光点
  ctx.fillStyle = 'rgba(255,255,255,0.80)';
  ctx.beginPath();
  ctx.arc(cx + cr * 0.52, cy - cr * 0.52, Math.max(1, s * 0.07), 0, Math.PI * 2);
  ctx.fill();
}

/** 伐木场：双层树冠 + 树干 */
function _iconLumberMill(ctx, cx, cy, s) {
  const top = cy - s * 0.36;
  const mid = cy - s * 0.04;
  const bot = cy + s * 0.14;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  // 上层树冠
  ctx.beginPath();
  ctx.moveTo(cx,           top);
  ctx.lineTo(cx - s * 0.22, mid);
  ctx.lineTo(cx + s * 0.22, mid);
  ctx.closePath();
  ctx.fill();
  // 下层树冠（更宽）
  ctx.beginPath();
  ctx.moveTo(cx,           mid - s * 0.04);
  ctx.lineTo(cx - s * 0.30, bot);
  ctx.lineTo(cx + s * 0.30, bot);
  ctx.closePath();
  ctx.fill();
  // 树干
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  const tw = s * 0.14, th = s * 0.20;
  ctx.fillRect(cx - tw / 2, bot, tw, th);
}

/** 箭塔：城楼轮廓 + 对角箭矢 */
function _iconArrowTower(ctx, cx, cy, s) {
  const tw = s * 0.42, th = s * 0.46;
  const tx = cx - tw / 2, ty = cy - th / 2 + s * 0.05;
  // 塔身
  ctx.fillStyle   = 'rgba(255,255,255,0.18)';
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth   = Math.max(1, s * 0.07);
  ctx.beginPath();
  ctx.rect(tx, ty, tw, th);
  ctx.fill();
  ctx.stroke();
  // 雉堞（偶数位置）
  const cw = tw / 3;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  for (let i = 0; i <= 2; i += 2) {
    ctx.fillRect(tx + i * cw + s * 0.01, ty - s * 0.12, cw - s * 0.01, s * 0.12);
  }
  // 箭矢（对角线 + 箭头）
  const ax1 = cx - s * 0.09, ay1 = cy + s * 0.15;
  const ax2 = cx + s * 0.10, ay2 = cy - s * 0.03;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth   = Math.max(1, s * 0.07);
  ctx.lineCap     = 'round';
  ctx.lineJoin    = 'round';
  ctx.beginPath();
  ctx.moveTo(ax1, ay1);
  ctx.lineTo(ax2, ay2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ax2, ay2);
  ctx.lineTo(ax2 - s * 0.11, ay2 - s * 0.01);
  ctx.moveTo(ax2, ay2);
  ctx.lineTo(ax2 - s * 0.01, ay2 + s * 0.11);
  ctx.stroke();
}

/** 炮塔：基座椭圆 + 斜向炮管 + 炮口光晕 */
function _iconCannonTower(ctx, cx, cy, s) {
  // 基座
  ctx.fillStyle   = 'rgba(255,255,255,0.18)';
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth   = Math.max(1, s * 0.07);
  ctx.beginPath();
  ctx.ellipse(cx, cy + s * 0.14, s * 0.28, s * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 炮管（右上方向）
  const angle = -Math.PI / 5.5;
  const blen  = s * 0.40;
  const bw    = s * 0.13;
  ctx.save();
  ctx.translate(cx - s * 0.04, cy + s * 0.10);
  ctx.rotate(angle);
  ctx.fillStyle   = 'rgba(255,255,255,0.88)';
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth   = Math.max(0.5, s * 0.04);
  ctx.beginPath();
  ctx.roundRect(0, -bw / 2, blen, bw, bw * 0.40);
  ctx.fill();
  ctx.stroke();
  // 炮口环
  ctx.strokeStyle = 'rgba(255,255,255,0.60)';
  ctx.lineWidth   = Math.max(0.5, s * 0.05);
  ctx.beginPath();
  ctx.arc(blen, 0, bw * 0.55, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // 炮口火光
  const fx = cx - s * 0.04 + Math.cos(angle) * (blen + s * 0.05);
  const fy = cy + s * 0.10 + Math.sin(angle) * (blen + s * 0.05);
  ctx.fillStyle = 'rgba(255,220,70,0.90)';
  ctx.beginPath();
  ctx.arc(fx, fy, Math.max(1.5, s * 0.08), 0, Math.PI * 2);
  ctx.fill();
}

/** 工人小屋：小屋轮廓 + 扳手 */
function _iconWorkerHut(ctx, cx, cy, s) {
  const roofTop  = cy - s * 0.36;
  const wallTop  = cy - s * 0.07;
  const wallBot  = cy + s * 0.35;
  const halfW    = s * 0.30;
  const roofHalf = s * 0.38;

  // 墙体
  ctx.fillStyle   = 'rgba(255,255,255,0.18)';
  ctx.strokeStyle = 'rgba(255,255,255,0.80)';
  ctx.lineWidth   = Math.max(1, s * 0.07);
  ctx.beginPath();
  ctx.rect(cx - halfW, wallTop, halfW * 2, wallBot - wallTop);
  ctx.fill();
  ctx.stroke();

  // 屋顶三角
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.beginPath();
  ctx.moveTo(cx,          roofTop);
  ctx.lineTo(cx - roofHalf, wallTop);
  ctx.lineTo(cx + roofHalf, wallTop);
  ctx.closePath();
  ctx.fill();

  // 门洞
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  const dw = s * 0.14, dh = s * 0.20;
  ctx.fillRect(cx - dw / 2, wallBot - dh, dw, dh);

  // 扳手（右下角区域）
  const wx = cx + halfW * 0.35, wy = cy + s * 0.08;
  const wr = s * 0.10;
  ctx.strokeStyle = 'rgba(255,230,100,0.90)';
  ctx.lineWidth   = Math.max(1, s * 0.07);
  ctx.lineCap     = 'round';
  // 扳手杆
  ctx.beginPath();
  ctx.moveTo(wx - wr * 0.7, wy + wr * 0.7);
  ctx.lineTo(wx + wr * 0.6, wy - wr * 0.6);
  ctx.stroke();
  // 扳手头（小圆）
  ctx.strokeStyle = 'rgba(255,230,100,0.85)';
  ctx.lineWidth   = Math.max(0.8, s * 0.05);
  ctx.beginPath();
  ctx.arc(wx + wr * 0.5, wy - wr * 0.5, wr * 0.55, 0, Math.PI * 2);
  ctx.stroke();
}

/** 围墙：砖块图案（两行对齐砖 + 一行偏移砖） */
function _iconWall(ctx, ox, oy, s) {
  const g  = Math.max(1.5, s * 0.07);   // 砖缝宽度
  const bh = (s - g * 4) / 3;           // 砖块高度（3行4缝）
  const bw = (s - g * 3) / 2;           // 整砖宽度（每行2砖3缝）
  ctx.fillStyle = 'rgba(255,255,255,0.72)';

  const drawBrick = (x, y, w) => {
    if (w > 0) ctx.fillRect(x, y, w, bh);
  };

  for (let row = 0; row < 3; row++) {
    const by  = oy + g + row * (bh + g);
    const odd = row % 2 === 1;
    if (!odd) {
      // 整齐行：2 块整砖
      drawBrick(ox + g,            by, bw);
      drawBrick(ox + g * 2 + bw,   by, bw);
    } else {
      // 偏移行：半砖 + 整砖 + 半砖
      const hw = bw / 2 - g / 2;
      drawBrick(ox,                          by, hw);
      drawBrick(ox + hw + g,                 by, bw);
      drawBrick(ox + hw + g * 2 + bw,        by, hw);
    }
  }
}
