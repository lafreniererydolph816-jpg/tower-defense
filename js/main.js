import { initCamera } from './camera.js';
import { initRenderer, draw, setSelectedCell, clearSelectedCell } from './renderer.js';
import { initUI, getActiveBuildingType, setActiveBuildingType, tryPlaceBuilding, handleCellClick, hideBuildingInfo, hideCellPanel, hideCorePanel, showCorePanel, openTalentDraft, refreshEcoUpgradeUI, _hideForceRepairHint } from './ui.js';
import { isValidCell, isCore, isObstacle, getBuilding, generateObstacles, clearObstacles } from './map.js';
import { initPhases, bossDefeated, gameFailed, skipPhase, resetPhases, pausePhaseTimer, resumePhaseTimer, getState as getPhaseState, PHASE } from './phases.js';
import {
  initMonsters, updateMonsters, spawnNormalWave, spawnBossWave, getMonsters, clearMonsters, clearSpawnTimers,
  applyCorpseExplosionFromDeath,
} from './monsters.js';
import { damageCore, getCoreHp, getCoreMaxHp, resetCore, getCoreLevel } from './core.js';
import { clearMap } from './map.js';
import {
  updateBuildingAttacks,
  updateCoreArmedAttack,
  clearAllCellAttackPriority,
  clearAllCellAttackEvolution,
} from './combat.js';
import { updateProjectiles, clearProjectiles } from './projectiles.js';
import { updateEconomy, resetEconomy, resetUpgrades, getGold, getWood, getIncomeRates, getWorkerRepairRate, tryKillTalentBonuses } from './economy.js';
import { updateAffordabilityUI } from './ui.js';
import { rebuildNavMesh } from './navmesh.js';
import { setOnWallChanged } from './map.js';
import { recalculateAllPaths } from './monsters.js';
import {
  initWorkers, updateWorkers, clearWorkers,
  isForceRepairMode, tryForceRepairTarget, cancelForceRepairMode,
} from './workers.js';
import { resetTalents, getOperationBonusSec, setReapKillSupplier } from './talents.js';
import { updateFX, resetFX } from './fx.js';
import { updateWavePreview, setPreviewSpawnRate } from './wavePreview.js';
import { initPreTalentUI, applyPreTalents } from './preTalents.js';
import {
  initBreakthrough, resetBreakthrough, registerMonsterKill, isTrialActive,
  onTrialEliteKilled, abortTrialRefund,
  getRunKillCount, getNextBreakthroughInfo,
} from './breakthrough.js';

setReapKillSupplier(getRunKillCount);

const canvas = document.getElementById('gameCanvas');

const mainMenuOverlay = document.getElementById('main-menu-overlay');
const btnStartGame    = document.getElementById('btn-start-game');
const gameIntroOverlay = document.getElementById('game-intro-overlay');
const btnGameIntro    = document.getElementById('btn-game-intro');
const gameIntroClose  = document.getElementById('game-intro-close');

// 怪物生成数量倍率（左侧滑动条：×1 ~ ×4）
let monsterSpawnRateMultiplier = 1;
{
  const slider = document.getElementById('monster-rate-slider');
  const valEl  = document.getElementById('monster-rate-val');
  if (slider) {
    const read = () => {
      const n = Number(slider.value);
      monsterSpawnRateMultiplier = Number.isFinite(n) ? n : 1;
      if (valEl) valEl.textContent = `×${monsterSpawnRateMultiplier.toFixed(1)}`;
    };
    slider.addEventListener('input', () => {
      read();
      setPreviewSpawnRate(monsterSpawnRateMultiplier);
      updateWavePreview(getPhaseState());
    });
    read();
  }
}

/** 是否已从主菜单进入游戏（主循环内各类模拟从此为 true） */
let gameStarted = false;
let lastTime = 0;
let lastDrawTime = 0;

// 把“开始游戏”点击监听提前注册：即使后续初始化报错，至少按钮也能响应
btnStartGame.addEventListener('click', () => {
  if (gameStarted) return;
  gameStarted = true;
  mainMenuOverlay.classList.add('hidden');
  try {
    applyPreTalents();
    resumePhaseTimer();
    lastTime = performance.now();
  } catch (err) {
    console.error('[StartGame] failed:', err);
  }
});

function openGameIntro() {
  if (!gameIntroOverlay || gameStarted) return;
  gameIntroOverlay.classList.remove('hidden');
  gameIntroOverlay.setAttribute('aria-hidden', 'false');
}

function closeGameIntro() {
  if (!gameIntroOverlay) return;
  gameIntroOverlay.classList.add('hidden');
  gameIntroOverlay.setAttribute('aria-hidden', 'true');
}

btnGameIntro?.addEventListener('click', (e) => {
  e.stopPropagation();
  openGameIntro();
});

gameIntroClose?.addEventListener('click', () => closeGameIntro());

gameIntroOverlay?.addEventListener('click', (e) => {
  if (e.target === gameIntroOverlay) closeGameIntro();
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || gameStarted) return;
  if (gameIntroOverlay && !gameIntroOverlay.classList.contains('hidden')) {
    closeGameIntro();
    e.preventDefault();
  }
});

// ── 资源 HUD 元素 ─────────────────────────────────────
const resGoldVal   = document.getElementById('res-gold-val');
const resGoldRate  = document.getElementById('res-gold-rate');
const resWoodVal   = document.getElementById('res-wood-val');
const resWoodRate  = document.getElementById('res-wood-rate');
const resKillsItem = document.getElementById('res-kills-item');
const resKillsVal  = document.getElementById('res-kills-val');
const resKillsReq  = document.getElementById('res-kills-req');

/** 资源 HUD 刷新间隔（秒）：0.5s 刷新一次，约为原先 0.25s 的一半频率；相同收入下每跳变化量约为原先两倍 */
const ECON_HUD_INTERVAL = 0.5;
let econRefreshTimer = 0;

function updateResourceHUD() {
  const { goldRate, woodRate } = getIncomeRates();
  resGoldVal.textContent  = getGold();
  resWoodVal.textContent  = getWood();
  resGoldRate.textContent = goldRate > 0 ? `+${goldRate}/s` : '';
  resWoodRate.textContent = woodRate > 0 ? `+${woodRate}/s` : '';
  updateAffordabilityUI();
  _updateKillsHUD();
}

function _updateKillsHUD() {
  if (!resKillsItem) return;
  const kills = getRunKillCount();
  const next  = getNextBreakthroughInfo();

  if (!next) {
    // 核心已满级
    resKillsVal.textContent = '最大';
    resKillsReq.textContent = '';
    resKillsItem.className  = 'res-item maxed';
  } else {
    resKillsVal.textContent = kills;
    resKillsReq.textContent = `/ ${next.kills}`;
    resKillsItem.className  = kills >= next.kills ? 'res-item ready' : 'res-item';
  }
}

// ── HUD 元素引用 ──────────────────────────────────────
const hudBadge   = document.getElementById('phase-badge');
const hudTimer   = document.getElementById('phase-timer');
const hudBar     = document.getElementById('phase-progress-bar');
const hudMeta    = document.getElementById('phase-meta');
const hudCoreHp  = document.getElementById('core-hp-fill');
const hudCoreVal = document.getElementById('core-hp-value');
const hudCoreLv  = document.getElementById('core-hud-lv');

// ── 结束遮罩 ──────────────────────────────────────────
const endOverlay  = document.getElementById('end-overlay');
const endIcon     = document.getElementById('end-icon');
const endTitle    = document.getElementById('end-title');
const endSubtitle = document.getElementById('end-subtitle');

function showEndScreen(won) {
  endIcon.textContent     = won ? '🏆' : '💀';
  endTitle.textContent    = won ? '游戏胜利' : '游戏失败';
  endSubtitle.textContent = won ? '你守住了核心建筑！' : '核心建筑已被摧毁…';
  endOverlay.classList.remove('hidden');
}

function restartGame() {
  endOverlay.classList.add('hidden');
  clearAllCellAttackPriority();
  clearAllCellAttackEvolution();
  clearMonsters();
  resetFX();
  clearProjectiles();
  clearWorkers();
  clearMap();
  clearObstacles();
  generateObstacles();  // 每局随机新地形
  rebuildNavMesh();
  resetEconomy();
  resetTalents();
  applyPreTalents();   // 重开后重新注入预选天赋效果
  resetBreakthrough();
  resetCore();
  clearSelectedCell();
  hideCellPanel();
  hideCorePanel();
  setActiveBuildingType(null);
  cancelForceRepairMode();
  _hideForceRepairHint();
  resetUpgrades();
  refreshEcoUpgradeUI('gold_mine');
  refreshEcoUpgradeUI('lumber_mill');
  refreshEcoUpgradeUI('wall');
  refreshEcoUpgradeUI('worker_hut');
  refreshEcoUpgradeUI('arrow_tower');
  refreshEcoUpgradeUI('cannon_tower');
  updateCoreHUD();
  resetPhases();
}

// ── 核心 HUD ─────────────────────────────────────────
function updateCoreHUD() {
  const hp    = getCoreHp();
  const max   = getCoreMaxHp();
  const ratio = max > 0 ? hp / max : 0;
  hudCoreHp.style.width      = `${ratio * 100}%`;
  hudCoreHp.style.background = ratio > 0.5 ? '#74c0fc' : ratio > 0.25 ? '#ffa94d' : '#ff6b6b';
  hudCoreVal.textContent     = `${Math.ceil(hp)} / ${max}`;
  if (hudCoreLv) hudCoreLv.textContent = `Lv.${getCoreLevel()}`;
}

// ── 阶段 HUD ─────────────────────────────────────────
const PHASE_LABELS    = {
  [PHASE.OPERATION]: '运营阶段',
  [PHASE.NORMAL]:    '怪物来袭',
  [PHASE.BOSS]:      'BOSS 阶段',
};
const PHASE_DURATIONS = {
  [PHASE.NORMAL]: 10,
};

function updateHUD(state) {
  const { phase, cycle, wave, timeRemaining, totalCycles, wavesPerCycle } = state;

  hudBadge.textContent = PHASE_LABELS[phase] || phase;
  hudBadge.className   = phase;

  hudBar.className = phase;
  if (phase !== PHASE.BOSS && timeRemaining !== null) {
    const total = phase === PHASE.OPERATION
      ? ((cycle === 1 && wave === 1) ? 60 : 30) + getOperationBonusSec()
      : (PHASE_DURATIONS[phase] || 1);
    hudBar.style.width = `${(timeRemaining / total) * 100}%`;
  }

  if (phase === PHASE.BOSS) {
    hudTimer.textContent = '∞';
    hudTimer.classList.remove('urgent');
  } else {
    hudTimer.textContent = timeRemaining ?? '';
    hudTimer.classList.toggle('urgent', timeRemaining <= 5);
  }

  if (state.gameWon) {
    showEndScreen(true);
  } else if (state.gameLost) {
    showEndScreen(false);
  } else {
    hudMeta.textContent = `第 ${cycle} / ${totalCycles} 轮 · 波次 ${wave} / ${wavesPerCycle}`;
  }
}

// ── 初始化各模块 ──────────────────────────────────────

initRenderer(canvas);

initUI({ onBuildPlaced: () => { /* 游戏循环自动重绘 */ } });

initBreakthrough({
  onNeedTalentUI(choices, options) {
    openTalentDraft(choices, options, () => {
      updateCoreHUD();
      updateResourceHUD();
      ['gold_mine', 'lumber_mill', 'wall', 'worker_hut', 'arrow_tower', 'cannon_tower'].forEach(t => refreshEcoUpgradeUI(t));
    });
  },
});

initCamera(canvas, {
  onUpdate:    () => { /* 游戏循环自动重绘 */ },
  onDragStart: () => {
    hideCellPanel();
    hideCorePanel();
    cancelForceRepairMode();
    _hideForceRepairHint();
  },
  onCellClick: ({ col, row, screenX, screenY }) => {
    if (!isValidCell(col, row)) return;

    if (isCore(col, row)) {
      hideCellPanel();
      clearSelectedCell();
      showCorePanel(screenX, screenY);
      return;
    }

    // 强制修理模式：将点击路由给工人系统（障碍物/空格均可拒绝）
    if (isForceRepairMode()) {
      tryForceRepairTarget(col, row);
      _hideForceRepairHint();
      return;
    }

    if (isObstacle(col, row))   return;  // 天然障碍不可交互

    // 统一由 handleCellClick 决策：
    //   - 有建筑 → 打开格子管理面板
    //   - 空格 + 已选建筑类型 → 放置
    const consumed = handleCellClick(col, row, screenX, screenY);

    // 选中框跟随（有建筑时显示）
    if (getBuilding(col, row)) {
      setSelectedCell(col, row);
    } else {
      clearSelectedCell();
      if (!consumed) hideCellPanel();
    }
  },
});

// 统一判断：当前存活（未死亡、未到核心）的 Boss 数量
function _activeBossCount() {
  return getMonsters().filter(x => x.type === 'boss' && !x.dead && !x.reachedCore).length;
}

initMonsters({
  onReachCore: (m) => {
    if (m.trialElite) {
      abortTrialRefund();
      return;
    }
    const destroyed = damageCore(m.coreDamage);
    updateCoreHUD();
    if (destroyed) {
      clearSpawnTimers();
      gameFailed();
    } else if (m.type === 'boss' && _activeBossCount() === 0) {
      bossDefeated();
    }
  },
  onMonsterDied: (m) => {
    if (m.trialElite && isTrialActive()) {
      onTrialEliteKilled();
    } else if (!m.trialElite) {
      registerMonsterKill(m);
      tryKillTalentBonuses();
    }
    applyCorpseExplosionFromDeath(m);
    if (m.type === 'boss' && _activeBossCount() === 0) bossDefeated();
  },
});

initPhases({
  onPhaseChange: (state) => {
    updateHUD(state);
    updateWavePreview(state);

    if (state.phase === PHASE.NORMAL) {
      // 全局波次号 gw：1（第1循环第1波）→ 20（第4循环第5波）
      const gw    = (state.cycle - 1) * state.wavesPerCycle + state.wave;
      const k     = gw - 1;  // 0-indexed 便于公式计算

      // ── 数值倍率（线性递增）；每波 +30% 血量与攻击
      const mults = {
        hp:      1 + k * 0.30,
        atk:     1 + k * 0.30,
        speed:   1,
        coreDmg: 1 + k * 0.30,
      };

      spawnNormalWave(10, mults, monsterSpawnRateMultiplier);
    }

    if (state.phase === PHASE.BOSS) {
      // Boss 每轮出现时 HP/ATK ×5（Cycle1: 1×，Cycle2: 5×，Cycle3: 25×，Cycle4: 125×）
      const bossMult = Math.pow(5, state.cycle - 1);
      spawnBossWave({ hp: bossMult, atk: bossMult, speed: 1 + (state.cycle - 1) * 0.1 });
    }
  },
  onTick: (state) => updateHUD(state),
});

// 首屏停留主菜单：阶段计时应暂停，点「开始游戏」后再走表
pausePhaseTimer();

// ── 按钮事件 ──────────────────────────────────────────
document.getElementById('btn-skip-phase').addEventListener('click', () => skipPhase());
document.getElementById('btn-restart').addEventListener('click', () => restartGame());
document.getElementById('btn-restart-overlay').addEventListener('click', () => restartGame());

// ── 游戏主循环 ────────────────────────────────────────

function gameLoop(timestamp) {
  if (gameStarted) {
    const dt = Math.min((timestamp - lastTime) / 1000, 0.1);
    lastTime = timestamp;
    updateMonsters(dt);
    updateFX(dt);
    updateWorkers(dt);
    updateBuildingAttacks(dt);
    updateCoreArmedAttack(dt);
    updateProjectiles(dt);
    updateEconomy(dt);

    econRefreshTimer += dt;
    if (econRefreshTimer >= ECON_HUD_INTERVAL) {
      econRefreshTimer = 0;
      updateResourceHUD();
    }
  } else {
    lastTime = timestamp;
  }

  // 渲染节流：draw() 代价较高（整张地图重绘），将渲染频率限制在约 30fps。
  const DRAW_INTERVAL_MS = 33; // ~30fps
  if (!lastDrawTime || timestamp - lastDrawTime >= DRAW_INTERVAL_MS) {
    lastDrawTime = timestamp;
    draw();
  }
  requestAnimationFrame(gameLoop);
}

// ── 工人系统初始化 ────────────────────────────────────
initWorkers({ getRepairRate: getWorkerRepairRate });

// ── NavMesh 初始化 & 初始障碍物生成 ──────────────────
generateObstacles();  // 首局随机地形
rebuildNavMesh();

// 围墙变化时：重建可见性图，并刷新所有存活怪物的路径
setOnWallChanged(() => {
  rebuildNavMesh();
  recalculateAllPaths();
});

// 初始 HUD（含天赋运营时长加成）
updateHUD({ ...getPhaseState(), gameWon: false, gameLost: false });
updateCoreHUD();
updateResourceHUD();
setPreviewSpawnRate(monsterSpawnRateMultiplier);
updateWavePreview(getPhaseState());

// 初始天赋预选 UI
initPreTalentUI();

requestAnimationFrame(gameLoop);
