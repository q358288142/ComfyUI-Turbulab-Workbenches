"""
TURBULAB 图像编辑工作台 v3.2 — Single-Card All-in-One Image Editing Studio for ComfyUI
Nodes:
  1. TurbulabWorkbench         - Front pure-white studio card (6 images + large scrollable prompt + compact T-slider + 1K/2K/4K + hover-follow live comparer & save)
                                 Outputs a single compact TURBULAB_PIPE bundle (zero top gap, invisible wire).
  2. TurbulabWorkbenchUnpack   - Backend unpacker (tucked in engine group) -> image_1..6, prompt, strength, resolution.
  3. TurbulabWorkbenchReceiver - Backend auto-saver (OUTPUT_NODE) -> saves PNG to output/ & pushes live result to Workbench UI.
"""

import hashlib
import json
import os

import numpy as np
import torch
from PIL import Image, ImageOps
from PIL.PngImagePlugin import PngInfo

import folder_paths

try:
    from server import PromptServer
except Exception:
    PromptServer = None

RESOLUTION_MAP = {
    "1K": 1024,
    "2K": 2048,
    "4K": 4096,
}

DEFAULT_STATE = json.dumps(
    {
        "images": [],
        "prompt": "",
        "strength": 0.5,
        "res_tier": "2K",
        "last_result": None,
    },
    ensure_ascii=False,
)


def _clamp_unit(value: float) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return 0.5
    return round(max(0.0, min(1.0, v)), 4)


def _resolve_resolution(tier) -> int:
    return RESOLUTION_MAP.get(str(tier or "2K").upper(), 2048)


def _compute_state_signature(data: dict) -> str:
    m = hashlib.sha256()
    clean = {
        "images": (data.get("images", []) if isinstance(data.get("images"), list) else [])[:6],
        "prompt": str(data.get("prompt", "") or ""),
        "strength": _clamp_unit(data.get("strength", 0.5)),
        "res_tier": str(data.get("res_tier", "2K") or "2K").upper(),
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


class TurbulabWorkbench:
    """Front studio workbench outputting a single TURBULAB_PIPE bundle."""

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

    RETURN_TYPES = ("TURBULAB_PIPE",)
    RETURN_NAMES = ("pipe",)
    FUNCTION = "run"
    CATEGORY = "TURBULAB"

    @classmethod
    def IS_CHANGED(cls, state_json: str):
        try:
            data = json.loads(state_json or "{}")
            return _compute_state_signature(data if isinstance(data, dict) else {})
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

        pipe = {
            "images": out_images,
            "prompt": str(data.get("prompt", "") or ""),
            "strength": _clamp_unit(data.get("strength", 0.5)),
            "resolution": _resolve_resolution(data.get("res_tier", "2K")),
            "pipe_hash": _compute_state_signature(data),
        }
        return (pipe,)


class TurbulabWorkbenchUnpack:
    """Backend unpacker separating TURBULAB_PIPE into individual ports."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "pipe": ("TURBULAB_PIPE",),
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
    )
    RETURN_NAMES = (
        "image_1",
        "image_2",
        "image_3",
        "image_4",
        "image_5",
        "image_6",
        "prompt",
        "strength",
        "resolution",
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
            _clamp_unit((pipe or {}).get("strength", 0.5)),
            int((pipe or {}).get("resolution", 2048)),
        )


class TurbulabWorkbenchReceiver:
    """Backend auto-saver that saves PNGs to output/ and pushes live preview to TurbulabWorkbench."""

    def __init__(self):
        self.output_dir = folder_paths.get_output_directory()
        self.type = "output"
        self.compress_level = 4

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "filename_prefix": ("STRING", {"default": "TURBULAB图像编辑"}),
            },
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ()
    FUNCTION = "save_and_push"
    OUTPUT_NODE = True
    CATEGORY = "TURBULAB"

    def save_and_push(self, images, filename_prefix="TURBULAB图像编辑", prompt=None, extra_pnginfo=None):
        full_output_folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
            filename_prefix, self.output_dir, images[0].shape[1], images[0].shape[0]
        )
        results = []
        for batch_number, image in enumerate(images):
            i = 255.0 * image.cpu().numpy()
            img = Image.fromarray(np.clip(i, 0, 255).astype(np.uint8))
            metadata = PngInfo()
            if prompt is not None:
                metadata.add_text("prompt", json.dumps(prompt))
            if extra_pnginfo is not None:
                for k, v in extra_pnginfo.items():
                    metadata.add_text(k, json.dumps(v))

            filename_with_batch = filename.replace("%batch_num%", str(batch_number))
            file = f"{filename_with_batch}_{counter:05}_.png"
            img.save(os.path.join(full_output_folder, file), pnginfo=metadata, compress_level=self.compress_level)
            results.append({"filename": file, "subfolder": subfolder, "type": self.type})
            counter += 1

        if PromptServer is not None and results:
            try:
                PromptServer.instance.send_sync("turbulab.workbench.result", results[-1])
            except Exception:
                pass

        return {"ui": {"images": results}}


NODE_CLASS_MAPPINGS = {
    "TurbulabWorkbench": TurbulabWorkbench,
    "TurbulabWorkbenchUnpack": TurbulabWorkbenchUnpack,
    "TurbulabWorkbenchReceiver": TurbulabWorkbenchReceiver,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "TurbulabWorkbench": "TURBULAB 图像编辑工作台",
    "TurbulabWorkbenchUnpack": "TURBULAB 工作台解包（后台）",
    "TurbulabWorkbenchReceiver": "TURBULAB 工作台回传与保存（后台）",
}
