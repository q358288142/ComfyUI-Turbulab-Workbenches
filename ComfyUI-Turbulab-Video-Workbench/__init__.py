"""
TURBULAB Video Workbench (v2.0) — Single-Card All-in-One Video Studio for ComfyUI
6 Reference Images (upload/replace/toggle/delete + sidebar drag + paste) + Enlarged Scrollable Prompt + Compact Seconds + Compact Aspect Ratio & 480p/540p/720p/1080p (with Subgraph/Flattened-Prompt Resolution Enforcement) + Built-in Video Player & Real Pixel Readout
"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
