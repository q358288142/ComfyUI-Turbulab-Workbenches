# ComfyUI-Turbulab-Video-Workbench（TURBULAB 视频工作台 v2.0）

与图像编辑工作台一脉相承的暗黑黑曜石极简单卡视频工作台（零额外依赖）：
- **6 张参考图**：支持上传、粘贴、拖拽覆盖旧图、从左侧资产栏拖入、单图点击 `●`/`○` 隐藏关闭或 `×` 删除，自动提示 `文生视频 / 单图·图生视频 / 双图·首尾帧 / 多图融合参考`。
- **大视野带滑轮视频提示词**：按黄金比例大幅放大提示词输入框，内置常驻自定义滑轮滚动条与鼠标滚轮直滚（兼容 ComfyUI Nodes 2.0 与经典画布）。
- **紧凑视频时长（秒）**：黑曜石 T 滑块（`3s–15s`）+ `5s / 8s(8G) / 10s / 15s(12G+)` 快捷档位。
- **紧凑比例与 P 数清晰度（输出像素真生效保护）**：`16:9 / 9:16 / 3:4 / 4:3 / 1:1` + `480p(8G流畅) / 540p(12G推荐) / 720p(高清) / 1080p(高显存)`，自动按 32 倍数精确换算 `width × height`，并在提交队列时自动穿透子图（Subgraph `proxyWidgets`）与残留 `ResolutionSelector` 强制写入底层视频生成节点，彻底杜绝清晰度档位不生效的问题。
- **右侧自带视频播放器 + 实测像素回显**：自动捕获下游 `SaveVideo / VHS_VideoCombine` 的成片循环播放，底部实时读取成片真实解码像素（`实测 W×H`）并支持一键下载。

## 安装方法
1. 删除旧版 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Video-Workbench` 文件夹。
2. 解压新版压缩包至 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Video-Workbench`。
3. 重启 ComfyUI 并强制刷新浏览器（`Ctrl+Shift+R` / `Cmd+Shift+R`）。
