import { BUILDINGS, drawBuildingIcon } from './buildings.js';
import { placeBuilding, getBuilding, removeInstance, removeBuilding, getCellHp, getCellMaxHp, upgradeWallsHp } from './map.js';
import {
  getBuildingPriority,
  getCellAttackPriority,
  setCellAttackPriority,
  getCellAttackEvolutionStage,
  getCellAttackEvolution,
  setCellAttackEvolutionStage,
  clearCellAttackEvolution,
  getRapidBonus,
} from './combat.js';
import {
  canAfford, spend, getGold, getWood,
  getBuildCost, getUpgradeLevel, getCurrentIncome,
  getUpgradeCost, upgradeEcoBuilding, getWallHp, getWorkerRepairRate, MAX_LEVEL,
  getTowerUpgradeDmgMult, getTowerUpgradeAspdMult,
} from './economy.js';
import {
  spawnWorker, despawnWorker, despawnWorkersAtCell,
  enterForceRepairMode, cancelForceRepairMode,
  getWorkerForHutInstance,
} from './workers.js';
import { getCoreLevel } from './core.js';
import {
  canStartBreakthrough, startBreakthrough, getNextBreakthroughInfo,
  getRunKillCount, isTrialActive, confirmBreakthroughSelection,
} from './breakthrough.js';
import { getFreeBuildsLeft, consumeFreeBuild } from './talents.js';

let activeBuildingType = null;
let onBuildPlaced      = null;

// 面板当前绑定的格子坐标
let _panelCell = null;  // { col, row }

const cellPanel   = document.getElementById('cell-panel');
const corePanel   = document.getElementById('core-panel');
const sidebarHint = document.getElementById('sidebar-hint');
const gameCanvas  = document.getElementById('gameCanvas');

let _corePanelVisible = false;

// 箭塔 Lv15 三选一进化（仅此一次）
const ARROW_EVO_POOL = [
  {
    id:   'heavy_bolt',
    name: '重型弩箭',
    desc: '弩箭宽 0.3 格，沿直线贯穿所有怪物并各造成伤害，命中时击退 1 格',
  },
  {
    id:   'rapid_repeater',
    name: '增强连弩',
    desc: '攻速固定变为 5/s；每次命中使本格塔伤害永久 +2%（上限 +100%）',
  },
  {
    id:   'scatter_tower',
    name: '散射箭塔',
    desc: '攻击范围 ×1.5，每发伤害减半，但可同时攻击 5 个敌人',
  },
];

// 炮塔 Lv15 三选一进化（仅此一次）
const CANNON_EVO_POOL = [
  {
    id:   'heavy_cannon',
    name: '重型炮台',
    desc: '攻击逻辑不变，炮弹溅射范围扩大至 1.5 格，但每发伤害减半',
  },
  {
    id:   'flamethrower',
    name: '喷火器',
    desc: '持续喷射火焰，对攻击距离内 60° 扇形区域每 0.1s 造成 1/25 基础伤害',
  },
  {
    id:   'high_explosive',
    name: '高爆弹',
    desc: '攻击伤害 ×2，攻速固定 0.2/s，对 Boss/精英额外 ×1.5 伤害',
  },
];

// ── 初始化 ────────────────────────────────────────────

export function initUI(callbacks = {}) {
  onBuildPlaced = callbacks.onBuildPlaced || null;

  // 绘制侧边栏图标 & 费用标签（动态读取，支持升级后涨价）
  Object.keys(BUILDINGS).forEach(type => {
    const el = document.getElementById('sb-icon-' + type);
    if (el) drawBuildingIcon(el, type, 36);

    const btn = document.querySelector(`.sidebar-btn[data-type="${type}"]`);
    if (!btn) return;
    const baseCost = BUILDINGS[type].cost;
    if (!baseCost) return;
    const costEl = document.createElement('div');
    costEl.className = 'sb-cost';
    costEl.innerHTML =
      `<span class="sb-cost-item gold" data-need-gold="0">◈0</span>` +
      `<span class="sb-cost-item wood" data-need-wood="0">◆0</span>`;
    btn.appendChild(costEl);
  });

  // 绑定升级按钮（经济建筑 + 围墙 + 工人小屋 + 攻击塔）
  ['gold_mine', 'lumber_mill', 'wall', 'worker_hut', 'arrow_tower', 'cannon_tower'].forEach(type => {
    const btn = document.getElementById(`eco-upbtn-${type}`);
    if (!btn) return;
    btn.addEventListener('click', () => {
      const ok = upgradeEcoBuilding(type);
      if (!ok) {
        _flashBtn(btn);
        return;
      }
      if (type === 'wall') upgradeWallsHp(getWallHp());  // 全图围墙 HP 同步
      refreshEcoUpgradeUI(type);
      _refreshBuildCostLabel(type);
      updateAffordabilityUI();
      if (onBuildPlaced) onBuildPlaced();

      // 若当前“单元格属性窗”正在打开，升级后立刻刷新属性数值
      if (cellPanel.classList.contains('visible') && _panelCell) {
        refreshCellPanel(_panelCell.col, _panelCell.row);
      }
    });
    refreshEcoUpgradeUI(type);
  });

  // 初始化所有侧边栏的建造费用显示
  Object.keys(BUILDINGS).forEach(type => _refreshBuildCostLabel(type));

  // 侧边栏建筑选择
  document.querySelectorAll('.sidebar-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.type;
      setActiveBuildingType(activeBuildingType === type ? null : type);
    });
  });

  // 面板关闭按钮
  document.getElementById('cp-close-btn').addEventListener('click', hideCellPanel);

  // 加建按钮（使用动态 buildCost，支持经济建筑升级后涨价）
  document.getElementById('cp-btn-add').addEventListener('click', () => {
    if (!_panelCell) return;
    const cell = getBuilding(_panelCell.col, _panelCell.row);
    if (!cell) { hideCellPanel(); return; }
    const useFree = getFreeBuildsLeft() > 0;
    const cost    = useFree ? { gold: 0, wood: 0 } : getBuildCost(cell.type);
    if (!useFree && !canAfford(cost)) {
      _flashBtn(document.getElementById('cp-btn-add'));
      return;
    }
    const ok = placeBuilding(_panelCell.col, _panelCell.row, cell.type);
    if (ok) {
      if (useFree) consumeFreeBuild();
      else spend(cost);
      if (cell.type === 'worker_hut') {
        const updated = getBuilding(_panelCell.col, _panelCell.row);
        spawnWorker(_panelCell.col, _panelCell.row, updated.instances.length - 1);
      }
      if (onBuildPlaced) onBuildPlaced();
      updateAffordabilityUI();
      refreshCellPanel(_panelCell.col, _panelCell.row);
    }
  });

  // 拆除 1 个
  document.getElementById('cp-btn-remove').addEventListener('click', () => {
    if (!_panelCell) return;
    const cell = getBuilding(_panelCell.col, _panelCell.row);
    if (!cell) { hideCellPanel(); return; }
    const removeIdx = cell.instances.length - 1;
    if (cell.type === 'worker_hut') despawnWorker(_panelCell.col, _panelCell.row, removeIdx);
    removeInstance(_panelCell.col, _panelCell.row, removeIdx);
    if (onBuildPlaced) onBuildPlaced();
    updateAffordabilityUI();
    const remaining = getBuilding(_panelCell.col, _panelCell.row);
    if (remaining) {
      refreshCellPanel(_panelCell.col, _panelCell.row);
    } else {
      // 整格被移除：重置该格箭塔/炮塔进化状态
      clearCellAttackEvolution(_panelCell.col, _panelCell.row, 'arrow_tower');
      clearCellAttackEvolution(_panelCell.col, _panelCell.row, 'cannon_tower');
      hideCellPanel();
    }
  });

  // 全部拆除
  document.getElementById('cp-btn-clear').addEventListener('click', () => {
    if (!_panelCell) return;
    const cell = getBuilding(_panelCell.col, _panelCell.row);
    if (cell && cell.type === 'worker_hut') despawnWorkersAtCell(_panelCell.col, _panelCell.row);
    removeBuilding(_panelCell.col, _panelCell.row);
    // 整格被移除：重置该格箭塔/炮塔进化状态
    clearCellAttackEvolution(_panelCell.col, _panelCell.row, 'arrow_tower');
    clearCellAttackEvolution(_panelCell.col, _panelCell.row, 'cannon_tower');
    if (onBuildPlaced) onBuildPlaced();
    updateAffordabilityUI();
    hideCellPanel();
  });

  // 点击面板外部关闭
  window.addEventListener('mousedown', (e) => {
    if (cellPanel.classList.contains('visible') && !cellPanel.contains(e.target)) {
      hideCellPanel();
    }
    if (corePanel?.classList.contains('visible') && !corePanel.contains(e.target)) {
      hideCorePanel();
    }
  }, true);

  // Esc：取消放置 / 关闭面板 / 取消强制修理
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setActiveBuildingType(null);
      hideCellPanel();
      hideCorePanel();
      cancelForceRepairMode();
      _hideForceRepairHint();
    }
  });

  document.getElementById('core-panel-close')?.addEventListener('click', hideCorePanel);
  document.getElementById('core-panel-breakthrough')?.addEventListener('click', () => {
    if (startBreakthrough()) {
      refreshCorePanel();
      if (onBuildPlaced) onBuildPlaced();
      updateAffordabilityUI();
    } else {
      _flashBtn(document.getElementById('core-panel-breakthrough'));
    }
  });
}

// ── 放置模式 ──────────────────────────────────────────

export function getActiveBuildingType() { return activeBuildingType; }

export function setActiveBuildingType(type) {
  activeBuildingType = type;
  document.querySelectorAll('.sidebar-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });
  sidebarHint.classList.toggle('hidden', !type);
  if (type) {
    gameCanvas.classList.add('placing');
    gameCanvas.classList.remove('dragging');
  } else {
    gameCanvas.classList.remove('placing');
  }
}

/**
 * 点击地图格子时调用。
 *   - 格子有建筑 → 打开格子管理面板
 *   - 格子为空 + 有选中建筑类型 → 放置第一个实例
 *   - 格子有建筑 + 有选中相同类型 → 仍打开面板（面板内可点加建）
 * @returns {boolean} 是否消费了点击事件
 */
export function handleCellClick(col, row, screenX, screenY) {
  const existing = getBuilding(col, row);

  if (existing) {
    // 无论是否选中了建筑类型，有建筑时优先打开管理面板
    showCellPanel(col, row, screenX, screenY);
    return true;
  }

  // 空格子：尝试放置
  if (activeBuildingType) {
    return tryPlaceBuilding(col, row);
  }

  return false;
}

/**
 * 直接放置建筑（空格或同类加建）。
 */
export function tryPlaceBuilding(col, row) {
  if (!activeBuildingType) return false;
  const useFree = getFreeBuildsLeft() > 0;
  const cost    = useFree ? { gold: 0, wood: 0 } : getBuildCost(activeBuildingType);

  if (!useFree && !canAfford(cost)) {
    _flashInsufficientTip(activeBuildingType);
    return false;
  }
  // 围墙使用当前升级血量而非建筑配置中的固定值
  const hpOverride = activeBuildingType === 'wall' ? getWallHp() : undefined;
  const placed = placeBuilding(col, row, activeBuildingType, hpOverride);
  if (placed) {
    // 在空格首次放置时，重置该格的箭塔/炮塔进化状态（避免继承旧数据）。
    clearCellAttackEvolution(col, row, 'arrow_tower');
    clearCellAttackEvolution(col, row, 'cannon_tower');

    if (useFree) consumeFreeBuild();
    else spend(cost);
    if (activeBuildingType === 'worker_hut') {
      const cell = getBuilding(col, row);
      spawnWorker(col, row, cell.instances.length - 1);
    }
    if (onBuildPlaced) onBuildPlaced();
    updateAffordabilityUI();
  }
  return placed;
}

// ── 格子管理面板 ──────────────────────────────────────

export function showCellPanel(col, row, screenX, screenY) {
  _panelCell = { col, row };

  // 先定位到点击位置右下，让面板渲染出真实尺寸
  cellPanel.style.left = '0px';
  cellPanel.style.top  = '0px';
  cellPanel.classList.add('visible');
  refreshCellPanel(col, row);

  const pw = cellPanel.offsetWidth;
  const ph = cellPanel.offsetHeight;
  const mg = 8;
  let px = screenX + 14;
  let py = screenY + 14;
  // 优先显示在点击点右下；右边或下边放不下则翻转
  if (px + pw + mg > window.innerWidth)  px = screenX - pw - 14;
  if (py + ph + mg > window.innerHeight) py = screenY - ph - 14;
  cellPanel.style.left = `${px}px`;
  cellPanel.style.top  = `${py}px`;
  _clampCellPanel();
}

export function hideCellPanel() {
  cellPanel.classList.remove('visible');
  _panelCell = null;
}

/**
 * 把 cellPanel 夹回窗口可见区域内（四周留 8px 边距，左侧不侵入侧边栏）。
 * 在面板首次定位后、以及内容刷新导致面板尺寸变化后调用。
 */
function _clampCellPanel() {
  const mg       = 8;
  const sidebarW = 188; // 左侧侧边栏宽度（px）
  const pw = cellPanel.offsetWidth;
  const ph = cellPanel.offsetHeight;
  let   px = parseFloat(cellPanel.style.left) || 0;
  let   py = parseFloat(cellPanel.style.top)  || 0;

  // 右边界
  px = Math.min(px, window.innerWidth  - pw - mg);
  // 下边界
  py = Math.min(py, window.innerHeight - ph - mg);
  // 左边界（不覆盖侧边栏）
  px = Math.max(sidebarW + mg, px);
  // 上边界
  py = Math.max(mg, py);

  cellPanel.style.left = `${px}px`;
  cellPanel.style.top  = `${py}px`;
}

/**
 * 用当前格子最新数据刷新面板内容（加建/拆除后调用）。
 */
export function refreshCellPanel(col, row) {
  const cell = getBuilding(col, row);
  if (!cell) { hideCellPanel(); return; }
  const cfg = BUILDINGS[cell.type];
  if (!cfg) return;

  // 图标 & 标题
  drawBuildingIcon(document.getElementById('cp-icon'), cell.type, 28);
  document.getElementById('cp-name').textContent = cfg.name;
  document.getElementById('cp-desc').textContent = cfg.desc;
  const maxInstances = cell.type === 'wall' ? 1 : 4;
  document.getElementById('cp-count').textContent = cell.instances.length;
  document.getElementById('cp-max').textContent   = `/${maxInstances}`;

  // 实例列表
  const instContainer = document.getElementById('cp-instances');
  instContainer.innerHTML = cell.instances.map((inst, i) => {
    const ratio = Math.max(0, inst.hp / inst.maxHp);
    const color = ratio > 0.5 ? '#69db7c' : ratio > 0.25 ? '#ffa94d' : '#ff6b6b';
    return `
      <div class="cp-inst-row">
        <span class="cp-inst-label">#${i + 1}</span>
        <div class="cp-inst-hp-wrap">
          <div class="cp-inst-hp-bar">
            <div class="cp-inst-hp-fill" style="width:${ratio * 100}%;background:${color}"></div>
          </div>
          <div class="cp-inst-hp-text">${Math.ceil(inst.hp)} / ${inst.maxHp}</div>
        </div>
      </div>`;
  }).join('');

  // 属性列表（单实例数值 × 数量；产出使用当前升级等级）
  const n      = cell.instances.length;
  const income = getCurrentIncome(cell.type);   // 0 for non-eco

  const isAttackTower = cell.type === 'arrow_tower' || cell.type === 'cannon_tower';
  const atkDmgMult    = isAttackTower ? getTowerUpgradeDmgMult(cell.type)   : 1;
  const atkAspdMult   = isAttackTower ? getTowerUpgradeAspdMult(cell.type)  : 1;
  const shownAtkPower = cfg.attackPower > 0 ? cfg.attackPower * atkDmgMult : cfg.attackPower;
  const shownAtkAspd  = cfg.attackSpeed ? cfg.attackSpeed * atkAspdMult : cfg.attackSpeed;
  const fmt2 = (x) => {
    if (!Number.isFinite(x)) return String(x);
    const s = x.toFixed(2);
    return s.endsWith('.00') ? s.slice(0, -3) : s;
  };

  const rows   = [];
  if (cfg.attackPower > 0)
    rows.push(['攻击力',   `${Math.round(shownAtkPower)}${n > 1 ? ` ×${n}` : ''}`]);
  if (cfg.attackRange > 0)
    rows.push(['攻击范围', `${cfg.attackRange} 格`]);
  if (cfg.attackPower > 0 && cfg.attackSpeed)
    rows.push(['攻击速度', `${fmt2(shownAtkAspd)} 次/秒${n > 1 ? ` ×${n}` : ''}`]);
  if (income > 0)
    rows.push(['产出', `${income * n} / 秒${n > 1 ? ` (×${n})` : ''}`]);
  if (cell.type === 'worker_hut')
    rows.push(['修复速率', `${getWorkerRepairRate()} HP/s${n > 1 ? ` ×${n}` : ''}`, '修复速率']);
  // 增强连弩累积增伤
  if (cell.type === 'arrow_tower' && getCellAttackEvolution(col, row, 'arrow_tower')?.stage1 === 'rapid_repeater') {
    const bonus = getRapidBonus(col, row);
    rows.push(['连弩增伤', `+${Math.round(bonus * 100)}% / 100%`]);
  }
  // 围墙使用升级后的实际血量，其他建筑读配置值
  const baseHp = cell.type === 'wall' ? getWallHp() : cfg.hp;
  rows.push(['最大血量', `${baseHp * n}${n > 1 ? ` (×${n})` : ''}`]);

  document.getElementById('cp-stats').innerHTML = rows.map(([k, v]) =>
    `<div class="cp-stat-row">
       <span class="cp-stat-key">${k}</span>
       <span class="cp-stat-val">${v}</span>
     </div>`
  ).join('');

  // 指定攻击目标（仅攻击型建筑：箭塔/炮塔）
  let prioSection = document.getElementById('cp-prio-section');
  if (isAttackTower) {
    if (!prioSection) {
      prioSection = document.createElement('div');
      prioSection.id = 'cp-prio-section';
      prioSection.className = 'cp-prio-section';
      document.getElementById('cp-stats').after(prioSection);
    }

    const cur = getCellAttackPriority(col, row) || getBuildingPriority(cell.type) || 'normal';

    prioSection.innerHTML =
      `<div class="cp-prio-title">指定攻击目标</div>
       <div class="cp-prio-row">
         <button class="prio-btn ${cur === 'normal' ? 'active' : ''}" data-prio="normal">普通</button>
         <button class="prio-btn ${cur === 'boss'   ? 'active' : ''}" data-prio="boss">Boss</button>
       </div>`;

    prioSection.querySelectorAll('button[data-prio]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prio = btn.dataset.prio;
        if (prio !== 'normal' && prio !== 'boss') return;
        setCellAttackPriority(col, row, prio);
        refreshCellPanel(col, row);
      });
    });
  } else if (prioSection) {
    prioSection.remove();
  }

  // 攻击塔进化（10/20/30，单元格触发；保守：每种塔各 5 个选项）
  if (isAttackTower) {
    const evoSectionId = 'cp-evo-section';
    let evoSection = document.getElementById(evoSectionId);
    if (!evoSection) {
      evoSection = document.createElement('div');
      evoSection.id = evoSectionId;
      evoSection.className = 'cp-prio-section';
      document.getElementById('cp-stats').after(evoSection);
    }

    const towerLv = getUpgradeLevel(cell.type);
    const evo = getCellAttackEvolution(col, row, cell.type);
    const chosen = {
      1: evo?.stage1 ?? null,
      2: evo?.stage2 ?? null,
      3: evo?.stage3 ?? null,
    };

    const pool = cell.type === 'arrow_tower' ? ARROW_EVO_POOL : CANNON_EVO_POOL;
    // 箭塔 / 炮塔：均为 Lv15 三选一，仅此一次
    const stageCfg = [{ stage: 1, reqLv: 15, label: '进化 Lv15（仅此一次）' }];

    const getNameById = (id) => pool.find(x => x.id === id)?.name ?? '已进化';

    const btnHTML = stageCfg.map(({ stage, reqLv, label }) => {
      const already = chosen[stage];
      const prevOk = stage === 1 ? true : !!chosen[stage - 1];
      const unlocked = towerLv >= reqLv;
      const disabled = already !== null || !unlocked || !prevOk;
      const text = already
        ? `已进化：${getNameById(already)}`
        : (unlocked && prevOk ? label : `${label}（未解锁）`);
      return `
        <button class="cp-btn cp-evo-btn${disabled ? ' disabled' : ''}"
                data-evo-stage="${stage}" ${disabled ? 'disabled' : ''}>
          ${text}
        </button>`;
    }).join('');

    evoSection.innerHTML =
      `<div class="cp-prio-title">攻击进化</div>
       <div class="cp-evo-grid">${btnHTML}</div>`;

    evoSection.querySelectorAll('button[data-evo-stage]').forEach(btn => {
      btn.addEventListener('click', () => {
        const stageIdx = parseInt(btn.dataset.evoStage, 10);
        if (!Number.isFinite(stageIdx)) return;
        if (chosen[stageIdx]) return;
        if (stageIdx > 1 && !chosen[stageIdx - 1]) return;

        // 从池里抽 3 个不重复选项
        const used = new Set([chosen[1], chosen[2], chosen[3]].filter(Boolean));
        const eligible = pool.filter(x => !used.has(x.id));
        if (!eligible.length) return;

        // 抽样到 3 个互斥（pool 最少为 5，除非前置阶段异常）
        const pick = [];
        const candidates = eligible.slice();
        const need = Math.min(3, candidates.length);
        for (let i = 0; i < need; i++) {
          const j = Math.floor(Math.random() * candidates.length);
          pick.push(candidates.splice(j, 1)[0]);
        }

        openEvolutionDraft(pick, (optionId) => {
          setCellAttackEvolutionStage(col, row, cell.type, stageIdx, optionId);
          refreshCellPanel(col, row);
        });
      });
    });
  } else {
    const evoSection = document.getElementById('cp-evo-section');
    if (evoSection) evoSection.remove();
  }

  // 工人操控区（仅工人小屋）
  let forceSection = document.getElementById('cp-force-section');
  if (cell.type === 'worker_hut') {
    if (!forceSection) {
      forceSection = document.createElement('div');
      forceSection.id = 'cp-force-section';
      forceSection.className = 'cp-force-section';
      document.getElementById('cp-stats').after(forceSection);
    }
    forceSection.innerHTML =
      `<div class="cp-force-title">工人操控</div>` +
      cell.instances.map((_, i) => {
        const w     = getWorkerForHutInstance(col, row, i);
        const stTxt = !w ? '无工人'
          : w.forcedTarget  ? `强制→(${w.forcedTarget.col},${w.forcedTarget.row})`
          : w.state === 'repairing' ? '修理中'
          : w.state === 'moving'    ? '移动中'
          : '待机';
        return `<div class="cp-force-row">
          <span class="cp-force-label">工人#${i + 1}: <span class="cp-worker-state">${stTxt}</span></span>
          <button class="cp-btn cp-force-btn" data-worker-inst="${i}">指定修理</button>
        </div>`;
      }).join('');

    // 绑定指定修理按钮
    forceSection.querySelectorAll('.cp-force-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const instIdx = parseInt(btn.dataset.workerInst, 10);
        enterForceRepairMode(col, row, instIdx);
        hideCellPanel();
        _showForceRepairHint();
      });
    });
  } else if (forceSection) {
    forceSection.remove();
  }

  // 加建按钮状态（围墙不可叠加）
  const addBtn  = document.getElementById('cp-btn-add');
  if (cell.type === 'wall') {
    addBtn.disabled  = true;
    addBtn.innerHTML = '单格限一座';
  } else {
    const addCost = getBuildCost(cell.type);
    const maxed   = cell.instances.length >= 4;
    const freeOk  = getFreeBuildsLeft() > 0;
    addBtn.disabled = maxed || (!freeOk && !canAfford(addCost));
    addBtn.innerHTML = maxed
      ? '✓ 已满 4 个'
      : freeOk
        ? `＋ 加建 <span class="cp-add-cost" style="color:#69db7c">（免费）</span>`
        : `＋ 加建 <span class="cp-add-cost">
             <span class="gold">◈${addCost.gold || 0}</span>
             <span class="wood">◆${addCost.wood || 0}</span>
           </span>`;
  }

  // 拆除按钮
  document.getElementById('cp-btn-remove').disabled = false;

  // 内容更新后重新夹住面板，防止加建/拆除导致面板变高后超出窗口
  if (cellPanel.classList.contains('visible')) {
    _clampCellPanel();
  }
}

function _showForceRepairHint() {
  const el = document.getElementById('force-repair-hint');
  if (el) el.classList.remove('hidden');
}

export function _hideForceRepairHint() {
  const el = document.getElementById('force-repair-hint');
  if (el) el.classList.add('hidden');
}

// ── 可负担样式刷新 ────────────────────────────────────

export function updateAffordabilityUI() {
  const g = getGold();
  const w = getWood();

  // 建造数量叠价等会改变 getBuildCost，需同步侧边栏 ◈/◆ 数字（不能只靠升级回调）
  Object.keys(BUILDINGS).forEach(type => _refreshBuildCostLabel(type));

  document.querySelectorAll('.sidebar-btn').forEach(btn => {
    const type = btn.dataset.type;
    const cost = getBuildCost(type);
    if (!cost || (!cost.gold && !cost.wood)) return;
    const affordable = g >= (cost.gold || 0) && w >= (cost.wood || 0);
    btn.classList.toggle('unaffordable', !affordable);
    const goldEl = btn.querySelector('.sb-cost-item.gold');
    const woodEl = btn.querySelector('.sb-cost-item.wood');
    if (goldEl) goldEl.classList.toggle('lacking', g < (cost.gold || 0));
    if (woodEl) woodEl.classList.toggle('lacking', w < (cost.wood || 0));
  });

  // 同步升级按钮可负担状态
  ['gold_mine', 'lumber_mill', 'wall', 'worker_hut', 'arrow_tower', 'cannon_tower'].forEach(type => {
    const btn  = document.getElementById(`eco-upbtn-${type}`);
    if (!btn || btn.classList.contains('maxed')) return;
    const cost = getUpgradeCost(type);
    if (!cost) return;
    btn.disabled = !(g >= cost.gold && w >= cost.wood);
  });

  // 若格子面板开着，同步加建按钮的造价数字与禁用态（与 refreshCellPanel 一致）
  if (_panelCell && cellPanel.classList.contains('visible')) {
    const cell = getBuilding(_panelCell.col, _panelCell.row);
    if (cell && cell.type !== 'wall') {
      const addCost = getBuildCost(cell.type);
      const addBtn  = document.getElementById('cp-btn-add');
      const maxed   = cell.instances.length >= 4;
      const freeOk  = getFreeBuildsLeft() > 0;
      addBtn.disabled = maxed || (!freeOk && !canAfford(addCost));
      addBtn.innerHTML = maxed
        ? '✓ 已满 4 个'
        : freeOk
          ? `＋ 加建 <span class="cp-add-cost" style="color:#69db7c">（免费）</span>`
          : `＋ 加建 <span class="cp-add-cost">
               <span class="gold">◈${addCost.gold || 0}</span>
               <span class="wood">◆${addCost.wood || 0}</span>
             </span>`;
    }
  }

  if (_corePanelVisible) refreshCorePanel();
}

// ── 旧接口兼容（main.js 调用） ────────────────────────

/** @deprecated 改用 showCellPanel */
export function showBuildingInfo(col, row, screenX, screenY) {
  showCellPanel(col, row, screenX, screenY);
}

export function hideBuildingInfo() {
  hideCellPanel();
}

// ── 内部辅助 ──────────────────────────────────────────

function _flashInsufficientTip(type) {
  const btn = document.querySelector(`.sidebar-btn[data-type="${type}"]`);
  if (!btn) return;
  btn.classList.add('flash-error');
  setTimeout(() => btn.classList.remove('flash-error'), 500);
}

function _flashBtn(btn) {
  if (!btn) return;
  btn.classList.add('flash-error');
  setTimeout(() => btn.classList.remove('flash-error'), 500);
}

/**
 * 刷新经济建筑的升级 UI（等级、产出、升级按钮费用/状态）。
 * 升级完成或游戏刷新后调用。
 */
export function refreshEcoUpgradeUI(type) {
  const lv     = getUpgradeLevel(type);
  const income = getCurrentIncome(type);
  const cost   = getUpgradeCost(type);   // null = 满级

  const lvEl   = document.getElementById(`eco-lv-${type}`);
  const rateEl = document.getElementById(`eco-rate-${type}`);
  const btn    = document.getElementById(`eco-upbtn-${type}`);
  const costEl = document.getElementById(`eco-upcost-${type}`);

  if (lvEl)   lvEl.textContent  = `Lv.${lv}`;
  if (rateEl) {
    if (type === 'wall') {
      rateEl.textContent = `HP: ${getWallHp()}`;
      rateEl.className   = 'eco-rate eco-rate-hp';
    } else if (type === 'worker_hut') {
      rateEl.textContent = `修 ${getWorkerRepairRate()}/s`;
      rateEl.className   = 'eco-rate eco-rate-repair';
    } else if (type === 'arrow_tower' || type === 'cannon_tower') {
      const dmg  = getTowerUpgradeDmgMult(type);
      const aspd = getTowerUpgradeAspdMult(type);
      rateEl.textContent = `Dmg×${dmg.toFixed(2)} / Aspd×${aspd.toFixed(2)}`;
      rateEl.className   = 'eco-rate';
    } else {
      rateEl.textContent = `${income} /s`;
      rateEl.className   = 'eco-rate';
    }
  }

  if (!btn) return;
  if (!cost) {
    // 已满级
    btn.textContent = '✓ 已满级';
    btn.disabled    = true;
    btn.classList.add('maxed');
  } else {
    btn.classList.remove('maxed');
    btn.disabled = !canAfford(cost);
    if (costEl) {
      costEl.innerHTML =
        `<span class="gold">◈${cost.gold}</span>` +
        `<span class="wood">◆${cost.wood}</span>`;
    }
  }
}

/**
 * 更新侧边栏按钮内的建造费用数字（升级涨价后同步显示）。
 */
function _refreshBuildCostLabel(type) {
  const btn  = document.querySelector(`.sidebar-btn[data-type="${type}"]`);
  if (!btn) return;
  const cost    = getBuildCost(type);
  const goldEl  = btn.querySelector('.sb-cost-item.gold');
  const woodEl  = btn.querySelector('.sb-cost-item.wood');
  if (goldEl) {
    goldEl.textContent          = `◈${cost.gold || 0}`;
    goldEl.dataset.needGold     = cost.gold || 0;
  }
  if (woodEl) {
    woodEl.textContent          = `◆${cost.wood || 0}`;
    woodEl.dataset.needWood     = cost.wood || 0;
  }
}

// ── 核心面板 & 天赋选择 ────────────────────────────────

export function showCorePanel(screenX, screenY) {
  if (!corePanel) return;
  _corePanelVisible = true;
  refreshCorePanel();
  corePanel.style.left = '0px';
  corePanel.style.top  = '0px';
  corePanel.classList.add('visible');
  const pw = corePanel.offsetWidth;
  const ph = corePanel.offsetHeight;
  const mg = 8;
  let px = screenX + 14;
  let py = screenY + 14;
  if (px + pw + mg > window.innerWidth)  px = screenX - pw - 14;
  if (py + ph + mg > window.innerHeight) py = screenY - ph - 14;
  px = Math.max(188, px);
  corePanel.style.left = `${px}px`;
  corePanel.style.top  = `${py}px`;
}

export function hideCorePanel() {
  if (!corePanel) return;
  _corePanelVisible = false;
  corePanel.classList.remove('visible');
}

export function refreshCorePanel() {
  if (!corePanel) return;
  const lv   = getCoreLevel();
  const kills = getRunKillCount();
  const next = getNextBreakthroughInfo();
  const elLv = document.getElementById('core-panel-level');
  const elK  = document.getElementById('core-panel-kills');
  const elN  = document.getElementById('core-panel-next');
  const btn  = document.getElementById('core-panel-breakthrough');
  const hint = document.getElementById('core-panel-hint');
  if (elLv) elLv.textContent = `当前等级：${lv} / 10`;
  if (elK)  elK.textContent  = `本局累计击杀点：${kills}（Boss 计 15 点）`;

  if (!next) {
    if (elN) elN.textContent = '核心已达最高等级。';
    if (btn) { btn.disabled = true; btn.textContent = '已满级'; }
    if (hint) hint.textContent = '';
    return;
  }
  if (isTrialActive()) {
    if (elN) elN.textContent = `试炼中：击败紫色「试炼精英」以完成 Lv.${next.targetLevel} 突破`;
    if (btn) { btn.disabled = true; btn.textContent = '试炼进行中…'; }
    if (hint) hint.textContent = '若精英抵达核心，将退还本次消耗的资源。';
  } else {
    if (elN) {
      elN.innerHTML =
        `升至 Lv.${next.targetLevel} 需：<span class="gold">◈${next.gold}</span> ` +
        `<span class="wood">◆${next.wood}</span> · 击杀点 ≥ ${next.kills}（当前 ${kills}）`;
    }
    if (btn) {
      btn.disabled = !canStartBreakthrough();
      btn.textContent = '发起突破试炼';
    }
    if (hint) hint.textContent = '试炼期间将召唤精英怪，击杀后在五个全局天赋中选一项。';
  }
}

/**
 * @param {{ id: string, name: string, desc: string }[]} choices
 * @param {{ maxPick?: number }} [options]
 * @param {() => void} [onDone]
 */
export function openTalentDraft(choices, options, onDone) {
  const ov   = document.getElementById('talent-overlay');
  const wrap = document.getElementById('talent-choices');
  if (!ov || !wrap) return;

  const maxPick = options?.maxPick ?? 1;
  const selected = new Set();

  wrap.innerHTML = '';

  const syncConfirmBtn = () => {
    const btn = _getTalentConfirmBtn();
    if (!btn) return;
    if (maxPick <= 1) {
      btn.disabled = selected.size !== 1;
    } else {
      // 双选：确认始终可点，未满两项时在点击时提示
      btn.disabled = false;
    }
  };

  for (const c of choices) {
    const b = document.createElement('button');
    b.type       = 'button';
    b.className  = 'talent-choice-btn';
    b.dataset.id = c.id;
    b.innerHTML  = `<div class="talent-choice-name">${c.name}</div><div class="talent-choice-desc">${c.desc}</div>`;
    b.addEventListener('click', () => {
      if (maxPick <= 1) {
        wrap.querySelectorAll('.talent-choice-btn').forEach(el => el.classList.remove('selected'));
        selected.clear();
        selected.add(c.id);
        b.classList.add('selected');
      } else if (selected.has(c.id)) {
        selected.delete(c.id);
        b.classList.remove('selected');
      } else if (selected.size < maxPick) {
        selected.add(c.id);
        b.classList.add('selected');
      }
      syncConfirmBtn();
    });
    wrap.appendChild(b);
  }

  const oldBtn = document.getElementById('talent-confirm-btn');
  if (oldBtn) {
    const newBtn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(newBtn, oldBtn);
    newBtn.classList.remove('hidden');
    newBtn.addEventListener('click', () => {
      if (maxPick <= 1) {
        if (selected.size !== 1) return;
        confirmBreakthroughSelection([...selected]);
      } else {
        if (selected.size !== 2) {
          alert('请选择两个天赋');
          return;
        }
        confirmBreakthroughSelection([...selected]);
      }
      ov.classList.add('hidden');
      newBtn.classList.add('hidden');
      onDone?.();
    });
  }

  syncConfirmBtn();
  ov.classList.remove('hidden');
}

function _getTalentConfirmBtn() {
  return document.getElementById('talent-confirm-btn');
}

/**
 * 进化选项弹窗（复用 talent-overlay UI，但使用传入的回调而不是突破天赋逻辑）。
 * @param {{ id: string, name: string, desc: string }[]} choices
 * @param {(optionId: string) => void} onPick
 */
export function openEvolutionDraft(choices, onPick) {
  const ov = document.getElementById('talent-overlay');
  const wrap = document.getElementById('talent-choices');
  if (!ov || !wrap) return;

  _getTalentConfirmBtn()?.classList.add('hidden');

  wrap.innerHTML = '';
  for (const c of choices) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'talent-choice-btn';
    b.innerHTML = `<div class="talent-choice-name">${c.name}</div><div class="talent-choice-desc">${c.desc}</div>`;
    b.addEventListener('click', () => {
      onPick?.(c.id);
      ov.classList.add('hidden');
    });
    wrap.appendChild(b);
  }
  ov.classList.remove('hidden');
}
