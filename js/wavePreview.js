/**
 * wavePreview.js — 右侧「下波预告」面板
 *
 * 对外 API：
 *   setPreviewSpawnRate(n)  ← 同步左侧滑条的怪物生成倍率
 *   updateWavePreview(state) ← 在 onPhaseChange / 初始化时调用
 */

import {
  MONSTER_STATS,
  ELITE_VARIANT,
  WAVE_NORMAL_PER_WAVE,
  WAVE_ELITE_PER_WAVE,
} from './monsters.js';
import { PHASE } from './phases.js';

// 与 main.js 滑条同步的倍率
let _spawnRate = 1;

/** 由 main.js 在滑条变动时调用 */
export function setPreviewSpawnRate(multiplier) {
  _spawnRate = Number.isFinite(multiplier) ? multiplier : 1;
}

// ── 波次数值倍率（与 main.js spawnNormalWave 逻辑保持一致） ──
function _waveMults(cycle, wave, wavesPerCycle) {
  const gw = (cycle - 1) * wavesPerCycle + wave;
  const k  = gw - 1;
  return {
    hp:      1 + k * 0.165,
    atk:     1 + k * 0.11,
    speed:   1,
    coreDmg: 1 + k * 0.11,
  };
}

// ── 在小 Canvas 上绘制怪物缩略图 ─────────────────────────
function _renderIcon(canvas, type, variant) {
  const ctx = canvas.getContext('2d');
  const W   = canvas.width;
  const H   = canvas.height;
  const cx  = W / 2;
  const cy  = H / 2;
  ctx.clearRect(0, 0, W, H);

  if (type === 'normal') {
    const r = W * 0.30;
    ctx.fillStyle   = MONSTER_STATS.normal.color;
    ctx.strokeStyle = MONSTER_STATS.normal.borderColor;
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle   = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - r * 0.28, cy - r * 0.32, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

  } else if (type === 'elite' && variant) {
    const v  = ELITE_VARIANT[variant];
    const er = W * 0.27;
    ctx.fillStyle   = v.color;
    ctx.strokeStyle = v.borderColor;
    ctx.lineWidth   = 2;

    if (variant === 'tank') {
      const w = er * 2.2;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - w / 2, w, w, 4);
      ctx.fill();
      ctx.stroke();
    } else if (variant === 'summoner') {
      ctx.beginPath();
      ctx.arc(cx, cy, er, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, er * 1.52, 0, Math.PI * 2);
      ctx.stroke();
    } else if (variant === 'assassin') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.rect(-er * 1.1, -er * 1.1, er * 2.2, er * 2.2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      const w = er * 2;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - w / 2, w, w, 6);
      ctx.fill();
      ctx.stroke();
    }

    if (v.label) {
      ctx.fillStyle    = 'rgba(255,255,255,0.95)';
      ctx.font         = `bold ${Math.round(W * 0.34)}px Segoe UI`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(v.label, cx, cy + 1);
    }

  } else if (type === 'boss') {
    const sz = W * 0.70;
    const vl = cx - sz / 2;
    const vt = cy - sz / 2;
    ctx.fillStyle   = MONSTER_STATS.boss.color;
    ctx.strokeStyle = MONSTER_STATS.boss.borderColor;
    ctx.lineWidth   = 2;
    ctx.beginPath();
    ctx.roundRect(vl, vt, sz, sz, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle    = 'rgba(255,255,255,0.9)';
    ctx.font         = `bold ${Math.round(W * 0.46)}px Segoe UI`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', cx, cy + 1);
  }
}

// ── 构建单条怪物卡片 DOM ──────────────────────────────────
function _buildCard(type, variant, name, countText, hp, speed, atk) {
  const card = document.createElement('div');
  card.className = 'wp-card';

  // 图标区
  const iconWrap = document.createElement('div');
  iconWrap.className = 'wp-icon-wrap';
  const cnv = document.createElement('canvas');
  cnv.width  = 44;
  cnv.height = 44;
  _renderIcon(cnv, type, variant);
  iconWrap.appendChild(cnv);

  // 文字区
  const info = document.createElement('div');
  info.className = 'wp-info';
  info.innerHTML =
    `<div class="wp-name">${name}</div>` +
    `<div class="wp-count">${countText}</div>` +
    `<div class="wp-stats">` +
      `<span class="wp-stat wp-stat-hp">❤&nbsp;${hp}</span>` +
      `<span class="wp-stat wp-stat-spd">⚡&nbsp;${speed}</span>` +
      `<span class="wp-stat wp-stat-atk">⚔&nbsp;${atk}</span>` +
    `</div>`;

  card.append(iconWrap, info);
  return card;
}

// ── 公开：刷新面板 ────────────────────────────────────────
/**
 * 根据当前阶段状态更新右侧预告面板。
 * 在 onPhaseChange 及初始化时调用。
 */
export function updateWavePreview(state) {
  const titleEl    = document.getElementById('wp-title');
  const subtitleEl = document.getElementById('wp-subtitle');
  const listEl     = document.getElementById('wp-list');
  if (!titleEl || !listEl) return;

  const { phase, cycle, wave, wavesPerCycle } = state;
  listEl.innerHTML = '';

  // ── Boss 阶段 ─────────────────────────────────────────
  if (phase === PHASE.BOSS) {
    titleEl.textContent   = 'BOSS 来袭';
    titleEl.dataset.phase = 'boss';
    subtitleEl.textContent = `第 ${cycle} 轮`;

    const bossMult  = 1 + (cycle - 1) * 0.5;
    const spdMult   = 1 + (cycle - 1) * 0.1;
    const bs        = MONSTER_STATS.boss;
    listEl.appendChild(_buildCard(
      'boss', null, 'Boss 怪',
      '×4',
      Math.round(bs.hp          * bossMult),
      parseFloat((bs.speed      * spdMult).toFixed(2)),
      Math.round(bs.attackPower * bossMult),
    ));
    return;
  }

  // ── 运营阶段（预告）/ 怪物阶段（正在来袭） ─────────────
  const isOp = phase === PHASE.OPERATION;
  titleEl.textContent    = isOp ? '下波预告' : '当前波次';
  titleEl.dataset.phase  = phase;
  subtitleEl.textContent = `第 ${cycle} 轮 · 波次 ${wave} / ${wavesPerCycle}`;

  const mults      = _waveMults(cycle, wave, wavesPerCycle);
  const ns         = MONSTER_STATS.normal;
  const nCount     = Math.max(1, Math.round(WAVE_NORMAL_PER_WAVE * _spawnRate));
  const eCount     = Math.max(1, Math.round(WAVE_ELITE_PER_WAVE  * _spawnRate));
  const variants   = Object.keys(ELITE_VARIANT);
  const perVariant = Math.ceil(eCount / variants.length);

  // 普通怪
  listEl.appendChild(_buildCard(
    'normal', null, '普通怪',
    `≈ ${nCount}`,
    Math.round(ns.hp          * mults.hp),
    parseFloat((ns.speed      * mults.speed).toFixed(2)),
    Math.round(ns.attackPower * mults.atk),
  ));

  // 精英变种
  const VARIANT_NAMES = { tank: '坦克精英', summoner: '召唤精英', assassin: '刺客精英' };
  for (const v of variants) {
    const ev = ELITE_VARIANT[v];
    listEl.appendChild(_buildCard(
      'elite', v,
      VARIANT_NAMES[v] ?? v,
      `≈ ${perVariant}`,
      Math.round(ns.hp          * mults.hp    * ev.hp),
      parseFloat((ns.speed      * mults.speed * ev.speed).toFixed(2)),
      Math.round(ns.attackPower * mults.atk   * ev.atk),
    ));
  }
}
