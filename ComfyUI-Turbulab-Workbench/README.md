# ComfyUI-Turbulab-Workbench（v3 全能单卡工作室版）

把 **6 图上传/拖拽覆盖 + 提示词 + 黑曜石 T 滑块 + 1K/2K/4K 像素 + 实时左右滑动对比 + 自动保存与一键下载** 全部整合进**一个纯白宽屏节点**，顶部无空白、无端口字样、连线隐形。

## 包含节点
- **TURBULAB 创作工作台**：主界面单卡（仅 1 个隐形 `pipe` 管线输出，消除顶部 9 端口空白区）。
- **TURBULAB 工作台解包（后台）**：放在后台渲染引擎分组内，将 `pipe` 拆出 `image_1`～`image_6`、`prompt`、`strength`、`resolution`。
- **TURBULAB 工作台回传与保存（后台）**：接在 `VAEDecode` 后，自动保存 PNG 到 `output/` 并实时把成图回传显示到主工作台右侧对比区。

## 安装方法
1. 删除旧版 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Workbench` 文件夹。
2. 解压新版压缩包至 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Workbench`。
3. 重启 ComfyUI 并强制刷新浏览器（`Ctrl+Shift+R` / `Cmd+Shift+R`），再拖入配套的 `TURBULAB_工作台_2612.json` 即可。
