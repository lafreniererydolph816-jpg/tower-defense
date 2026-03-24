// 地图配置
export const COLS = 30;
export const ROWS = 30;
export const CELL = 40; // 基础格子尺寸 px

// 核心建筑坐标（地图中心）
export const CORE_COL = Math.floor(COLS / 2);
export const CORE_ROW = Math.floor(ROWS / 2);

// 缩放限制
export const MIN_SCALE = 0.3;
export const MAX_SCALE = 4;

// 拖拽判定阈值（px）
export const DRAG_THRESHOLD = 5;
