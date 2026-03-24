import { COLS, ROWS, CELL, MIN_SCALE, MAX_SCALE, DRAG_THRESHOLD } from './config.js';

// 视口状态
let offsetX = 0;
let offsetY = 0;
let scale   = 1;

// 拖拽内部状态
let isDragging       = false;
let hasDragged       = false;
let mouseDownOnCanvas = false; // 标记 mousedown 是否发生在 canvas 上
let dragStartX       = 0;
let dragStartY       = 0;
let dragStartOffsetX = 0;
let dragStartOffsetY = 0;

// 拖拽开始时的回调（由 main.js 注入）
let onDragStart  = null;
// 点击格子时的回调：({ col, row, screenX, screenY })
let onCellClick  = null;

/**
 * 初始化摄像机，将地图居中，并注册所有鼠标/滚轮事件。
 */
export function initCamera(canvas, callbacks = {}) {
  onDragStart = callbacks.onDragStart || null;
  onCellClick = callbacks.onCellClick || null;

  centerOnCanvas(canvas);

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDragging        = true;
    hasDragged        = false;
    mouseDownOnCanvas = true;
    dragStartX        = e.clientX;
    dragStartY        = e.clientY;
    dragStartOffsetX  = offsetX;
    dragStartOffsetY  = offsetY;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (!hasDragged) {
      if (Math.sqrt(dx * dx + dy * dy) >= DRAG_THRESHOLD) {
        hasDragged = true;
        canvas.classList.add('dragging');
        if (onDragStart) onDragStart();
      } else {
        return;
      }
    }
    offsetX = dragStartOffsetX + dx;
    offsetY = dragStartOffsetY + dy;
    callbacks.onUpdate?.();
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    // 只有 mousedown 发生在 canvas 上才处理点击逻辑
    const wasClick = !hasDragged && mouseDownOnCanvas;
    isDragging        = false;
    hasDragged        = false;
    mouseDownOnCanvas = false;
    canvas.classList.remove('dragging');

    if (wasClick && onCellClick) {
      const { col, row } = screenToCell(e.clientX, e.clientY);
      onCellClick({ col, row, screenX: e.clientX, screenY: e.clientY });
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newScale   = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * zoomFactor));
    offsetX = e.clientX - (e.clientX - offsetX) * (newScale / scale);
    offsetY = e.clientY - (e.clientY - offsetY) * (newScale / scale);
    scale   = newScale;
    callbacks.onUpdate?.();
  }, { passive: false });

  window.addEventListener('resize', () => {
    const prevW = canvas.width;
    const prevH = canvas.height;
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    offsetX += (canvas.width  - prevW) / 2;
    offsetY += (canvas.height - prevH) / 2;
    callbacks.onUpdate?.();
  });
}

/**
 * 将地图居中对齐到画布。
 */
export function centerOnCanvas(canvas) {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  offsetX = canvas.width  / 2 - (COLS * CELL * scale) / 2;
  offsetY = canvas.height / 2 - (ROWS * CELL * scale) / 2;
}

/**
 * 将屏幕坐标转换为地图格子坐标。
 */
export function screenToCell(screenX, screenY) {
  const mapX = (screenX - offsetX) / scale;
  const mapY = (screenY - offsetY) / scale;
  return {
    col: Math.floor(mapX / CELL),
    row: Math.floor(mapY / CELL),
  };
}

/**
 * 返回当前视口变换参数，供 renderer 使用。
 */
export function getTransform() {
  return { offsetX, offsetY, scale };
}
