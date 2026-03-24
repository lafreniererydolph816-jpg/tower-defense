# 抖音小游戏 — 最小示例工程

## 使用步骤

1. 打开 **抖音开发者工具** → 导入项目 → 选择本目录 `douyin-minigame`（或复制到无中文路径，部分工具对路径敏感）。
2. 在 `project.config.json` 里把 **`appid`** 改成你在 [抖音开放平台](https://developer.open-douyin.com/) 创建小游戏后获得的 AppID。
3. 点击编译；模拟器应显示深蓝背景与「抖音小游戏最小示例」文字。

## 与主项目的关系

- 根目录的 **塔防完整版** 仍在 `../index.html` + `../js/*`，用浏览器 + `node server.js` 运行。
- 本目录 **仅验证** 抖音工具链与 `tt` 画布 API；真正接入需按 `../docs/抖音小游戏接入指南.md` 做打包与 UI 迁移。

## 后续

将 Vite 等构建输出的 **`game.js`（或主 bundle）** 覆盖/合并到本目录的 `game.js`，并保证入口与 `game.json` 一致。
