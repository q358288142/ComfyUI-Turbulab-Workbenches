# ComfyUI-Turbulab-Workbenches

**TURBULAB 纯白极简黑曜石 ComfyUI 单卡工作台合集（零额外依赖）**——将繁琐的多节点参数、多图参考、提示词与成片预览收拢进一张纯白宽屏主卡，后台自动完成解包与结果回传，让创作界面回归干净与专注。

## 核心优势

- **单端口隐形管线（告别蜘蛛网连线）**：前端主卡仅输出 1 个 `TURBULAB_PIPE` / `TURBULAB_VIDEO_PIPE` 管线，彻底消除传统工作流顶部大量端口造成的空白与连线杂乱，由后台 `Unpack` 与 `Receiver` 节点静默接管。
- **零额外依赖，开箱即用**：纯原生 Python 与前端实现，无需额外安装第三方库或复杂环境配置。
- **6 图智能参考管理**：支持上传、拖拽覆盖、左侧资产栏直接拖入，以及单图开关屏蔽（`●`/`○`）与一键删除。
- **创作闭环内置预览**：生图支持实时左右滑动对比与自动保存；视频支持内置循环播放器直接捕获下游 `SaveVideo / VHS_VideoCombine` 成片并一键下载。

## 包含工作台

### 1. `ComfyUI-Turbulab-Workbench`（图片工作台 v3）
- **核心功能**：6 图参考 + 提示词 + 黑曜石 T 滑块（`0–1`）+ `1K / 2K / 4K` 分辨率切换 + 实时左右滑动对比 + 自动保存 PNG 至 `output/` 与一键下载。
- **包含节点**：`TURBULAB 创作工作台`、`TURBULAB 工作台解包（后台）`、`TURBULAB 工作台回传与保存（后台）`。

### 2. `ComfyUI-Turbulab-Video-Workbench`（视频工作台）
- **核心功能**：6 张参考图（自动识别提示 `图生视频 / 首尾帧 / 多图融合参考`）+ 视频提示词 + 黑曜石时长滑块（`3s–15s`，含 `5s / 8s / 10s / 15s` 快捷档位）+ 比例与清晰度自动换算 + 右侧内置视频播放器。
- **智能分辨率对齐**：支持 `16:9 / 9:16 / 3:4 / 4:3 / 1:1` 与 `480p / 540p / 720p / 1080p`，后台自动按 32 的倍数换算精确 `width` 与 `height`，无需手动计算像素。

## 安装方法

1. 将本仓库中的 `ComfyUI-Turbulab-Workbench` 和 `ComfyUI-Turbulab-Video-Workbench` 文件夹放入 `ComfyUI/custom_nodes/` 目录下。
2. 重启 ComfyUI 并强制刷新浏览器（`Ctrl+Shift+R` / `Cmd+Shift+R`）即可使用。
