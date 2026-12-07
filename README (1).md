# ComfyUI-Turbulab-Workbenches

TURBULAB 纯白极简黑曜石单卡工作台合集（零额外依赖），包含图片与视频两套 ComfyUI 自定义节点工作台。

## 包含工作台

### 1. `ComfyUI-Turbulab-Workbench`（图片工作台 v3）
- 整合 6 图上传/拖拽覆盖、提示词、黑曜石 T 滑块、1K/2K/4K 像素分辨率、实时左右滑动对比、自动保存与一键下载。
- 包含节点：`TURBULAB 创作工作台`、`TURBULAB 工作台解包（后台）`、`TURBULAB 工作台回传与保存（后台）`。

### 2. `ComfyUI-Turbulab-Video-Workbench`（视频工作台）
- 整合 6 张参考图（支持上传、拖拽覆盖、左侧资产栏拖入、单图隐藏开关或删除，自动提示图生视频 / 首尾帧 / 多图融合参考）、视频提示词、黑曜石时长滑块（`3s–15s`）、比例与 `480p / 540p / 720p / 1080p` 清晰度自动换算。
- 右侧内置视频播放器，自动捕获下游 `SaveVideo / VHS_VideoCombine` 成片循环播放并支持一键下载。

## 安装方法
1. 下载或克隆本仓库：
   ```bash
   git clone https://github.com/q358288142/ComfyUI-Turbulab-Workbenches.git
   ```
2. 将仓库中的 `ComfyUI-Turbulab-Workbench` 和 `ComfyUI-Turbulab-Video-Workbench` 两个文件夹复制到 `ComfyUI/custom_nodes/` 目录下。
3. 重启 ComfyUI 并强制刷新浏览器（`Ctrl+Shift+R` / `Cmd+Shift+R`）。
