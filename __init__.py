"""
TURBULAB Video Workbench — Single-Card All-in-One Video Studio for ComfyUI
6 Reference Images (upload/replace/toggle/delete + sidebar drag) + Prompt + Seconds + Aspect Ratio + 480p/540p/720p/1080p + Built-in Video Player & Download
"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
