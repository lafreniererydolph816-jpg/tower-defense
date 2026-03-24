import { getOperationBonusSec } from './talents.js';

// 阶段常量
export const PHASE = {
  OPERATION: 'operation', // 运营阶段
  NORMAL:    'normal',    // 普通怪物阶段
  BOSS:      'boss',      // Boss 阶段
};

// 运营阶段：默认 30 秒；仅“首轮准备”（cycle=1, wave=1）使用 60 秒
const OPERATION_DURATION      = 30; // 秒（默认）
const OPERATION_DURATION_FIRST = 60; // 秒（首轮专用）

function _operationTotalSec() {
  const isFirstPrepare = currentCycle === 1 && currentWave === 1;
  return (isFirstPrepare ? OPERATION_DURATION_FIRST : OPERATION_DURATION) + getOperationBonusSec();
}
const NORMAL_DURATION    = 10; // 秒
const WAVES_PER_CYCLE    = 5;  // 每大循环的小波次数
const TOTAL_CYCLES       = 4;  // 大循环总次数

let currentPhase    = PHASE.OPERATION;
let currentCycle    = 1; // 1 ~ TOTAL_CYCLES
let currentWave     = 1; // 1 ~ WAVES_PER_CYCLE
let timeRemaining   = _operationTotalSec();
let timerInterval   = null;

// 外部回调
let onPhaseChange = null; // (state) => void
let onTick        = null; // (state) => void

// ── 公开 API ──────────────────────────────────────────

/**
 * 初始化并启动阶段计时器。
 * @param {{ onPhaseChange, onTick }} callbacks
 */
export function initPhases(callbacks = {}) {
  onPhaseChange = callbacks.onPhaseChange || null;
  onTick        = callbacks.onTick        || null;
  _startTimer();
}

/**
 * 通知系统 Boss 已被击败，推进到下一大循环。
 */
export function bossDefeated() {
  if (currentPhase !== PHASE.BOSS) return;
  if (currentCycle < TOTAL_CYCLES) {
    currentCycle++;
    currentWave   = 1;
    currentPhase  = PHASE.OPERATION;
    timeRemaining = _operationTotalSec();
    onPhaseChange?.(getState());
    _startTimer();
  } else {
    onPhaseChange?.({ ...getState(), gameWon: true });
  }
}

/**
 * 通知系统游戏失败（核心建筑被摧毁等）。
 */
export function gameFailed() {
  clearInterval(timerInterval);
  onPhaseChange?.({ ...getState(), gameLost: true });
}

/**
 * 重置所有阶段状态并重新开始第一个运营阶段。
 */
export function resetPhases() {
  clearInterval(timerInterval);
  timerInterval = null;
  currentPhase  = PHASE.OPERATION;
  currentCycle  = 1;
  currentWave   = 1;
  timeRemaining = _operationTotalSec();
  onPhaseChange?.(getState());
  _startTimer();
}

/** 暂停阶段倒计时（主菜单等） */
export function pausePhaseTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

/** 恢复阶段倒计时（Boss 阶段无计时器，不调起） */
export function resumePhaseTimer() {
  if (timerInterval !== null) return;
  if (currentPhase === PHASE.BOSS) return;
  _startTimer();
}

/**
 * 立即跳过当前阶段（测试用）。
 * - 运营/怪物阶段：停止当前计时器，立刻推进，再重启计时器
 * - Boss 阶段：等同于 bossDefeated()
 */
export function skipPhase() {
  if (currentPhase === PHASE.BOSS) {
    bossDefeated();
    return;
  }
  // 先停止旧 timer，防止 _advancePhase 执行后旧 timer 再次触发
  clearInterval(timerInterval);
  timeRemaining = 0;
  _advancePhase();
  // 如果推进后不是 Boss 阶段，重启计时器
  if (currentPhase !== PHASE.BOSS) {
    _startTimer();
  }
}

/**
 * 返回当前阶段快照。
 */
export function getState() {
  return {
    phase:         currentPhase,
    cycle:         currentCycle,
    wave:          currentWave,
    timeRemaining: timeRemaining,
    totalCycles:   TOTAL_CYCLES,
    wavesPerCycle: WAVES_PER_CYCLE,
  };
}

// ── 内部逻辑 ──────────────────────────────────────────

function _startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    timeRemaining = Math.max(0, timeRemaining - 1);
    onTick?.(getState());
    if (timeRemaining === 0) _advancePhase();
  }, 1000);
}

function _advancePhase() {
  if (currentPhase === PHASE.OPERATION) {
    // 运营结束 → 怪物阶段
    currentPhase  = PHASE.NORMAL;
    timeRemaining = NORMAL_DURATION;
    onPhaseChange?.(getState());

  } else if (currentPhase === PHASE.NORMAL) {
    if (currentWave < WAVES_PER_CYCLE) {
      // 还有波次 → 下一波运营
      currentWave++;
      currentPhase  = PHASE.OPERATION;
      timeRemaining = _operationTotalSec();
      onPhaseChange?.(getState());
    } else {
      // 五波结束 → Boss 阶段
      currentPhase  = PHASE.BOSS;
      timeRemaining = null;
      clearInterval(timerInterval);
      onPhaseChange?.(getState());
    }
  }
}
