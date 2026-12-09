"""
TURBULAB Video Workbench Nodes for ComfyUI (v2.0)
Nodes:
  1. TurbulabVideoWorkbench       - Front pure-white single-card video studio (1 invisible TURBULAB_VIDEO_PIPE output)
  2. TurbulabVideoWorkbenchUnpack - Backend unpacker -> image_1..image_6, prompt, seconds(FLOAT), width(INT), height(INT)
"""

import hashlib
import json
import os

import numpy as np
import torch
from PIL import Image, ImageOps

import folder_paths

# Exact P-tier short-side pixel targets aligned to multiples of 32
P_SHORT_SIDE = {
    "480p": 480,
    "540p": 544,
    "720p": 736,
    "1080p": 1088,
}

ASPECT_RATIOS = {
    "16:9": (16, 9),
    "9:16": (9, 16),
    "3:4": (3, 4),
    "4:3": (4, 3),
    "1:1": (1, 1),
}

DEFAULT_STATE = json.dumps(
    {
        "images": [],
        "prompt": "",
        "seconds": 5.0,
        "ratio": "3:4",
        "quality": "480p",
        "last_video": None,
    },
    ensure_ascii=False,
)


def _align32(v: float) -> int:
    # Half-up rounding so Python and JavaScript Math.floor(v / 32 + 0.5) * 32 match 100% identically
    return max(64, int(float(v) / 32.0 + 0.5) * 32)


def _compute_wh(ratio_key: str, quality_key: str):
    rw, rh = ASPECT_RATIOS.get(str(ratio_key or "3:4").strip(), (3, 4))
    short_side = P_SHORT_SIDE.get(str(quality_key or "480p").strip().lower(), 480)
    if rw <= rh:
        w = _align32(short_side)
        h = _align32(short_side * (rh / rw))
    else:
        h = _align32(short_side)
        w = _align32(short_side * (rw / rh))
    return int(w), int(h)


def _clamp_seconds(v) -> float:
    try:
        s = float(v)
    except (TypeError, ValueError):
        return 5.0
    return round(max(1.0, min(20.0, s)), 1)


def _compute_video_signature(data: dict) -> str:
    m = hashlib.sha256()
    ratio = str(data.get("ratio", "3:4") or "3:4").strip()
    quality = str(data.get("quality", "480p") or "480p").strip().lower()
    w, h = _compute_wh(ratio, quality)
    clean = {
        "images": (data.get("images", []) if isinstance(data.get("images"), list) else [])[:6],
        "prompt": str(data.get("prompt", "") or ""),
        "seconds": _clamp_seconds(data.get("seconds", 5.0)),
        "ratio": ratio,
        "quality": quality,
        "width": w,
        "height": h,
    }
    m.update(json.dumps(clean, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    for item in clean["images"]:
        if isinstance(item, dict) and item.get("enabled", True):
            fname = item.get("name", "")
            if fname and folder_paths.exists_annotated_filepath(fname):
                p = folder_paths.get_annotated_filepath(fname)
                m.update(str(os.path.getmtime(p)).encode("utf-8"))
    return m.hexdigest()


def _load_comfy_image(filename: str):
    if not filename or not isinstance(filename, str):
        return None
    if not folder_paths.exists_annotated_filepath(filename):
        return None
    image_path = folder_paths.get_annotated_filepath(filename)
    img = Image.open(image_path)
    img = ImageOps.exif_transpose(img)
    if img.mode == "I":
        img = img.point(lambda i: i * (1 / 255))
    rgb = img.convert("RGB")
    arr = np.array(rgb).astype(np.float32) / 255.0
    return torch.from_numpy(arr)[None,]


class TurbulabVideoWorkbench:
    """Front pure-white single-card video studio outputting a single TURBULAB_VIDEO_PIPE."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state_json": (
                    "STRING",
                    {
                        "default": DEFAULT_STATE,
                        "multiline": False,
                    },
                ),
            }
        }

    RETURN_TYPES = ("TURBULAB_VIDEO_PIPE",)
    RETURN_NAMES = ("pipe",)
    FUNCTION = "run"
    CATEGORY = "TURBULAB"

    @classmethod
    def IS_CHANGED(cls, state_json: str):
        try:
            data = json.loads(state_json or "{}")
            return _compute_video_signature(data if isinstance(data, dict) else {})
        except Exception:
            return hashlib.sha256((state_json or "").encode("utf-8")).hexdigest()

    def run(self, state_json: str):
        try:
            data = json.loads(state_json or "{}")
            if not isinstance(data, dict):
                data = {}
        except Exception:
            data = {}

        raw_images = data.get("images", [])
        if not isinstance(raw_images, list):
            raw_images = []

        out_images = []
        for idx in range(6):
            tensor = None
            if idx < len(raw_images) and isinstance(raw_images[idx], dict):
                item = raw_images[idx]
                if item.get("enabled", True) and item.get("name"):
                    tensor = _load_comfy_image(item["name"])
            out_images.append(tensor)

        prompt = str(data.get("prompt", "") or "")
        seconds = _clamp_seconds(data.get("seconds", 5.0))
        ratio = str(data.get("ratio", "3:4") or "3:4").strip()
        quality = str(data.get("quality", "480p") or "480p").strip().lower()
        width, height = _compute_wh(ratio, quality)

        pipe = {
            "images": out_images,
            "prompt": prompt,
            "seconds": seconds,
            "ratio": ratio,
            "quality": quality,
            "width": width,
            "height": height,
            "pipe_hash": _compute_video_signature(data),
        }
        return (pipe,)


class TurbulabVideoWorkbenchUnpack:
    """Backend unpacker for TURBULAB_VIDEO_PIPE."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "pipe": ("TURBULAB_VIDEO_PIPE",),
            }
        }

    RETURN_TYPES = (
        "IMAGE",
        "IMAGE",
        "IMAGE",
        "IMAGE",
        "IMAGE",
        "IMAGE",
        "STRING",
        "FLOAT",
        "INT",
        "INT",
    )
    RETURN_NAMES = (
        "image_1",
        "image_2",
        "image_3",
        "image_4",
        "image_5",
        "image_6",
        "prompt",
        "seconds",
        "width",
        "height",
    )
    FUNCTION = "unpack"
    CATEGORY = "TURBULAB"

    @classmethod
    def IS_CHANGED(cls, pipe):
        if isinstance(pipe, dict) and pipe.get("pipe_hash"):
            return str(pipe["pipe_hash"])
        return float("nan")

    def unpack(self, pipe):
        imgs = (pipe or {}).get("images", [None] * 6)
        imgs = list(imgs) + [None] * max(0, 6 - len(imgs))
        return (
            imgs[0],
            imgs[1],
            imgs[2],
            imgs[3],
            imgs[4],
            imgs[5],
            (pipe or {}).get("prompt", ""),
            _clamp_seconds((pipe or {}).get("seconds", 5.0)),
            int((pipe or {}).get("width", 480)),
            int((pipe or {}).get("height", 640)),
        )


NODE_CLASS_MAPPINGS = {
    "TurbulabVideoWorkbench": TurbulabVideoWorkbench,
    "TurbulabVideoWorkbenchUnpack": TurbulabVideoWorkbenchUnpack,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "TurbulabVideoWorkbench": "TURBULAB 视频工作台",
    "TurbulabVideoWorkbenchUnpack": "TURBULAB 视频解包（后台）",
}
