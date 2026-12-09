"""
TURBULAB 图像编辑工作台 — Single-Card All-in-One Image Editing Studio for ComfyUI
Multi-image upload/remove/toggle (1-6) + Scrollable Large Prompt + Compact Obsidian T-Slider (0-1) + Compact 1K/2K/4K + Hover-Follow Live Split Comparer
"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
