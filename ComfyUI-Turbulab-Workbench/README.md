# ComfyUI-Turbulab-Workbench（TURBULAB 图像编辑工作台 v3.2）

把 **6 图上传/拖拽覆盖 + 大视野带滑轮提示词框 + 紧凑黑曜石 T 滑块 + 紧凑 1K/2K/4K 像素 + 跟随鼠标实时滑动对比 + 自动保存与一键下载** 全部整合进**一个暗黑黑曜石宽屏节点**，顶部无空白、无端口字样、连线隐形。

## 包含节点
- **TURBULAB 图像编辑工作台**：主界面单卡（仅 1 个隐形 `pipe` 管线输出，消除顶部 9 端口空白区）。
- **TURBULAB 工作台解包（后台）**：放在后台渲染引擎分组内，将 `pipe` 拆出 `image_1`～`image_6`、`prompt`、`strength`、`resolution`。
- **TURBULAB 工作台回传与保存（后台）**：接在 `VAEDecode` 后，自动保存 PNG 到 `output/` 并实时把成图回传显示到主工作台右侧对比区。

## v3.2 更新亮点
1. **节点名称统一**：正式更名为 **TURBULAB 图像编辑工作台**（加载旧工作流自动同步新标题，无需重建节点）。
2. **跟随鼠标滑动对比**：「滑动对比」模式下鼠标移过右侧预览区即可实时丝滑跟随光标展现原图与成图对比，无需按住拖拽，零闪烁重绘。
3. **左侧黄金比例重构 + 提示词滑轮**：大幅放大提示词输入框，缩小底部「参考忠实度」与「输出像素」卡片占比，并为提示词框加入常驻可见自定义滑轮滚动条及鼠标滚轮直滚支持（兼容 ComfyUI Nodes 2.0 与经典画布）。

## 安装方法
1. 删除旧版 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Workbench` 文件夹。
2. 解压新版压缩包至 `ComfyUI/custom_nodes/ComfyUI-Turbulab-Workbench`。
3. 重启 ComfyUI 并强制刷新浏览器（`Ctrl+Shift+R` / `Cmd+Shift+R`）。
