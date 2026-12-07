"""
TURBULAB Workbench — All-in-One ComfyUI Node
Multi-image upload/remove/toggle (1-5) + Prompt + Minimalist Obsidian T-Slider (0-1) + Pixel Resolution
"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
