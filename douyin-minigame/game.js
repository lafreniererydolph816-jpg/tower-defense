/**
 * 抖音小游戏入口（最小示例）
 * 用于在「抖音开发者工具」中验证工程可编译、tt API 可用。
 * 完整塔防逻辑见上级目录 js/，需打包 + 平台适配后接入。
 */

/* global tt */

function main() {
  const info = tt.getSystemInfoSync ? tt.getSystemInfoSync() : {};
  const w = info.windowWidth || info.screenWidth || 375;
  const h = info.windowHeight || info.screenHeight || 667;
  const dpr = info.pixelRatio || 2;

  const canvas = tt.createCanvas();
  canvas.width = w * dpr;
  canvas.height = h * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#0d1b38';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#74c0fc';
  ctx.font = '16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('抖音小游戏最小示例 — Canvas OK', w / 2, h / 2 - 10);
  ctx.fillStyle = '#868e96';
  ctx.font = '12px sans-serif';
  ctx.fillText('请将塔防 bundle 接入并替换本 game.js', w / 2, h / 2 + 18);
}

try {
  main();
} catch (e) {
  console.error('[game.js]', e);
}
