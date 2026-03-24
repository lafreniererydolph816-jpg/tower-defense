/**
 * preTalents.js — 开局前天赋预选系统
 *
 * 对外 API：
 *   initPreTalentUI()   ← main.js 初始化时调用一次
 *   applyPreTalents()   ← 游戏开始 / 重开时调用，将预选天赋效果注入全局 mod
 */

import { TALENT_POOL } from './talents.js';

// ── 每分类最多选 4 个 ──────────────────────────────────
const MAX_PER_CAT = 4;

const CAT_CFG = {
  ATK: { label: '⚔ 攻击', color: '#ff6b6b', bg: 'rgba(255,107,107,0.12)', glow: 'rgba(255,107,107,0.45)' },
  DEF: { label: '🛡 防御', color: '#74c0fc', bg: 'rgba(116,192,252,0.12)', glow: 'rgba(116,192,252,0.45)' },
  ECO: { label: '◈ 经济', color: '#ffd43b', bg: 'rgba(255,212,59,0.12)',  glow: 'rgba(255,212,59,0.45)'  },
};

// 每类已选天赋 ID
const _selected = { ATK: new Set(), DEF: new Set(), ECO: new Set() };

// 当前显示的 tab
let _activeTab = 'ATK';

// ── 纯状态操作 ────────────────────────────────────────

function _cat(id) {
  if (id.startsWith('ATK')) return 'ATK';
  if (id.startsWith('DEF')) return 'DEF';
  if (id.startsWith('ECO')) return 'ECO';
  return null;
}

export function isPreSelected(id) {
  const c = _cat(id);
  return c ? _selected[c].has(id) : false;
}

/** 切换天赋选中状态。返回：true=已选中, false=已取消, null=该类已满无法选中 */
function _toggle(id) {
  const c = _cat(id);
  if (!c) return null;
  if (_selected[c].has(id)) { _selected[c].delete(id); return false; }
  if (_selected[c].size >= MAX_PER_CAT) return null;
  _selected[c].add(id);
  return true;
}

export function getCategoryCount(cat) { return _selected[cat]?.size ?? 0; }

export function getPreSelectedIds() {
  return [..._selected.ATK, ..._selected.DEF, ..._selected.ECO];
}

/**
 * 将所有预选天赋的 apply() 注入全局 mod。
 * 在 resetTalents() 之后调用，确保 mod 已重置。
 */
export function applyPreTalents() {
  const byId = Object.fromEntries(TALENT_POOL.map(t => [t.id, t]));
  for (const id of getPreSelectedIds()) {
    byId[id]?.apply();
  }
}

// ── UI ────────────────────────────────────────────────

/** 刷新列表区域 */
function _renderList() {
  const list = document.getElementById('pt-list');
  if (!list) return;
  const cat    = _activeTab;
  const cfg    = CAT_CFG[cat];
  const isFull = _selected[cat].size >= MAX_PER_CAT;
  const pool   = TALENT_POOL.filter(t => _cat(t.id) === cat);

  list.innerHTML = '';
  for (const t of pool) {
    const sel      = _selected[cat].has(t.id);
    const disabled = !sel && isFull;

    const card = document.createElement('div');
    card.className = 'pt-card' + (sel ? ' pt-selected' : '') + (disabled ? ' pt-disabled' : '');
    if (sel) {
      card.style.setProperty('--ptc', cfg.color);
      card.style.setProperty('--ptg', cfg.glow);
      card.style.setProperty('--ptb', cfg.bg);
    }

    card.innerHTML =
      `<div class="pt-card-name">${t.name}</div>` +
      `<div class="pt-card-desc">${t.desc}</div>`;

    if (!disabled) {
      card.addEventListener('click', () => {
        _toggle(t.id);
        _refreshCountBadges();
        _renderList();
      });
    }
    list.appendChild(card);
  }
}

/** 刷新三个 tab 的计数徽标 */
function _refreshCountBadges() {
  for (const cat of ['ATK', 'DEF', 'ECO']) {
    const el = document.getElementById(`pt-cnt-${cat}`);
    if (el) el.textContent = `${getCategoryCount(cat)} / ${MAX_PER_CAT}`;
  }
}

/** 初始化：绑定事件，首次渲染 */
export function initPreTalentUI() {
  const overlay  = document.getElementById('pre-talent-overlay');
  const btnOpen  = document.getElementById('btn-pre-talent');
  const btnClose = document.getElementById('pt-close');
  const tabs     = document.querySelectorAll('.pt-tab');

  if (!overlay || !btnOpen) return;

  btnOpen.addEventListener('click', () => {
    overlay.classList.remove('hidden');
    _refreshCountBadges();
    _renderList();
  });

  btnClose?.addEventListener('click', () => overlay.classList.add('hidden'));

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('pt-tab-active'));
      tab.classList.add('pt-tab-active');
      _activeTab = tab.dataset.cat;
      _refreshCountBadges();
      _renderList();
    });
  });

  // 初始徽标
  _refreshCountBadges();
}
