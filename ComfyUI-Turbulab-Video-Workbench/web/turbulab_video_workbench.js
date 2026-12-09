/**
 * TURBULAB 视频工作台 (v3.0) — Carbon+Lime / Alabaster Dual-Theme Video Studio
 * Path: web/turbulab_video_workbench.js
 *
 * Updates in v3.0:
 *   - Removed right-side floating rail; unified single-card studio architecture
 *   - Bi-directional ComfyUI theme linkage (Obsidian Dark <-> Light) with [☾ DARK | ☀ LIGHT] capsule switcher
 *   - Pure carbon black + acid neon-lime (#B8FF2C) dark palette & architectural alabaster light palette
 *   - Tactile hardware segmented pill controls with geometric aspect-ratio icons & precision scrollbar
 *   - Double-bezel "START" pill button with hover-reveal single-run batch count drawer (1–16)
 *   - Full-width bottom segmented vertical-bar progress indicator wired to ComfyUI live progress events
 *   - Right-click context menu on output video/GIF (copy current frame PNG, copy video link, download, open)
 *   - Retains full end-to-end Subgraph/ResolutionSelector resolution enforcement & decoded MP4 pixel readout
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const STYLE_ID = "turbulab-video-workbench-styles-v37";
const THEME_STORAGE_KEY = "turbulab_workbench_theme";
const THEME_EVENT_NAME = "turbulab:theme-change";

const RATIOS = [
  { key: "16:9", icon: `<svg viewBox="0 0 20 14"><rect x="1.5" y="2" width="17" height="10" rx="1.8"/></svg>` },
  { key: "9:16", icon: `<svg viewBox="0 0 14 20"><rect x="2.5" y="1.5" width="9" height="17" rx="1.8"/></svg>` },
  { key: "3:4", icon: `<svg viewBox="0 0 16 20"><rect x="2" y="1.5" width="12" height="17" rx="1.8"/></svg>` },
  { key: "4:3", icon: `<svg viewBox="0 0 20 16"><rect x="1.5" y="2" width="17" height="12" rx="1.8"/></svg>` },
  { key: "1:1", icon: `<svg viewBox="0 0 18 18"><rect x="2" y="2" width="14" height="14" rx="1.8"/></svg>` },
];

const QUALITIES = [
  { key: "480p", title: "480p", tag: "8G流畅", shortSide: 480 },
  { key: "540p", title: "540p", tag: "12G推荐", shortSide: 544 },
  { key: "720p", title: "720p", tag: "高清", shortSide: 736 },
  { key: "1080p", title: "1080p", tag: "高显存", shortSide: 1088 },
];

const RATIO_NUM = {
  "16:9": [16, 9],
  "9:16": [9, 16],
  "3:4": [3, 4],
  "4:3": [4, 3],
  "1:1": [1, 1],
};

const PROGRESS_SEGMENTS = 60;

const VIDEO_LATENT_GEN_CLASSES = new Set([
  "MiniMaxH3ReferenceToVideo",
  "MiniMaxH3ImageToVideo",
  "WanImageToVideo",
  "WanFirstLastFrameToVideo",
  "WanVaceToVideo",
  "Wan22ImageToVideoLatent",
  "WanTrackToVideo",
  "WanCameraImageToVideo",
  "WanPhantomSubjectToVideo",
  "WanVideoEmptyEmbeds",
  "WanVideoImageToVideoEncode",
  "EmptyHunyuanLatentVideo",
  "HunyuanImageToVideo",
  "HyVideoSampler",
  "EmptyLTXVLatentVideo",
  "LTXVImgToVideo",
  "EmptyMochiLatentVideo",
  "EmptyCosmosLatentVideo",
  "CosmosImageToVideoLatent",
  "EmptyLatentVideo",
]);

const VIDEO_SINK_CLASSES = new Set([
  "CreateVideo",
  "VHS_VideoCombine",
  "SaveVideo",
  "SaveWEBM",
]);

const activeVideoUpdaters = new Set();
const activeVideoProgressListeners = new Set();
const mountedVideoNodes = new Map();
let videoListenerRegistered = false;
let videoPromptPatcherInstalled = false;
let videoThemeWatcherInstalled = false;
let suppressVideoThemeSyncUntil = 0;

let sharedVideoProgress = {
  running: false,
  percent: 0,
  value: 0,
  max: 0,
  label: "就绪",
};

function readComfyPaletteId() {
  try {
    const v = app?.extensionManager?.setting?.get?.("Comfy.ColorPalette");
    if (typeof v === "string" && v) return v;
  } catch (_) {}
  try {
    const v = app?.ui?.settings?.getSettingValue?.("Comfy.ColorPalette");
    if (typeof v === "string" && v) return v;
  } catch (_) {}
  return "";
}

function paletteIdToTheme(paletteId) {
  const id = String(paletteId || "").toLowerCase();
  if (!id) return null;
  if (id === "light" || id.includes("milk") || id.includes("light")) return "light";
  return "dark";
}

function getSavedTheme() {
  const comfyTheme = paletteIdToTheme(readComfyPaletteId());
  if (comfyTheme) return comfyTheme;
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    if (t === "light" || t === "dark") return t;
  } catch (_) {}
  return "dark";
}

function savePreferredTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (_) {}
}

function normalizeTheme(t) {
  return t === "light" ? "light" : t === "dark" ? "dark" : getSavedTheme();
}

async function applyComfyThemePalette(theme) {
  const targetPalette = theme === "light" ? "light" : "obsidian_dark";
  suppressVideoThemeSyncUntil = Date.now() + 900;
  try {
    if (app?.extensionManager?.setting && typeof app.extensionManager.setting.set === "function") {
      await app.extensionManager.setting.set("Comfy.ColorPalette", targetPalette);
      return;
    }
  } catch (_) {}
  try {
    if (app?.ui?.settings && typeof app.ui.settings.setSettingValue === "function") {
      await app.ui.settings.setSettingValue("Comfy.ColorPalette", targetPalette);
    }
  } catch (_) {}
}

function broadcastThemeChange(theme, syncComfy = true) {
  savePreferredTheme(theme);
  if (syncComfy) {
    applyComfyThemePalette(theme);
  }
  try {
    window.dispatchEvent(new CustomEvent(THEME_EVENT_NAME, { detail: { theme } }));
  } catch (_) {}
}

function installComfyThemeWatcher() {
  if (videoThemeWatcherInstalled) return;
  videoThemeWatcherInstalled = true;
  let lastPalette = readComfyPaletteId();
  setInterval(() => {
    if (Date.now() < suppressVideoThemeSyncUntil) return;
    const cur = readComfyPaletteId();
    if (cur && cur !== lastPalette) {
      lastPalette = cur;
      const mapped = paletteIdToTheme(cur);
      if (mapped) {
        broadcastThemeChange(mapped, false);
      }
    }
  }, 800);
}

function emitVideoProgress(patch) {
  sharedVideoProgress = { ...sharedVideoProgress, ...patch };
  for (const fn of activeVideoProgressListeners) {
    try {
      fn(sharedVideoProgress);
    } catch (_) {}
  }
}

function align32(v) {
  return Math.max(64, Math.floor(v / 32 + 0.5) * 32);
}

function computeWH(ratioKey, qualityKey) {
  const [rw, rh] = RATIO_NUM[ratioKey] || [3, 4];
  const q = QUALITIES.find((x) => x.key === String(qualityKey || "480p").toLowerCase()) || QUALITIES[0];
  const s = q.shortSide;
  if (rw <= rh) return [align32(s), align32(s * (rh / rw))];
  return [align32(s * (rw / rh)), align32(s)];
}

function registerVideoListener() {
  if (videoListenerRegistered) return;
  videoListenerRegistered = true;
  api.addEventListener("executed", (ev) => {
    const out = ev?.detail?.output;
    if (!out) return;
    const candidates = [
      ...(Array.isArray(out.videos) ? out.videos : []),
      ...(Array.isArray(out.gifs) ? out.gifs : []),
      ...(Array.isArray(out.images) ? out.images : []),
    ];
    const vid = candidates.find(
      (item) => item?.filename && /\.(mp4|webm|mov|mkv|gif)$/i.test(item.filename)
    );
    if (!vid) return;
    const stamped = { ...vid, _ts: Date.now() };
    for (const fn of activeVideoUpdaters) {
      try {
        fn(stamped);
      } catch (_) {}
    }
  });
  api.addEventListener("execution_start", () => {
    emitVideoProgress({ running: true, percent: 4, value: 0, max: 0, label: "启动中" });
  });
  api.addEventListener("progress", (ev) => {
    const d = ev?.detail || {};
    const val = Number(d.value) || 0;
    const max = Number(d.max) || 0;
    const pct = max > 0 ? Math.max(2, Math.min(99, Math.round((val / max) * 100))) : 50;
    emitVideoProgress({
      running: true,
      percent: pct,
      value: val,
      max,
      label: max > 0 ? `生成中 ${val}/${max}` : "生成中",
    });
  });
  api.addEventListener("executing", (ev) => {
    const node = ev?.detail?.node ?? ev?.detail;
    if (node === null || node === undefined) {
      emitVideoProgress({ running: false, percent: 100, label: "已完成" });
    } else if (!sharedVideoProgress.running) {
      emitVideoProgress({ running: true, percent: Math.max(sharedVideoProgress.percent, 8), label: "执行中" });
    }
  });
  api.addEventListener("execution_success", () => {
    emitVideoProgress({ running: false, percent: 100, label: "已完成" });
  });
  api.addEventListener("execution_error", () => {
    emitVideoProgress({ running: false, percent: 0, label: "执行出错" });
  });
  api.addEventListener("execution_interrupted", () => {
    emitVideoProgress({ running: false, percent: 0, label: "已中断" });
  });
}

async function triggerComfyRun(batchCount = 1) {
  const count = Math.max(1, Math.min(16, Math.round(Number(batchCount) || 1)));
  try {
    if (app && typeof app.queuePrompt === "function") {
      await app.queuePrompt(0, count);
      return true;
    }
  } catch (err) {
    console.warn("[TURBULAB 视频工作台] app.queuePrompt failed, trying button fallback:", err);
  }
  const btn = document.querySelector('[data-testid="queue-button"], .comfyui-queue-button, #queue-button');
  if (btn) {
    for (let i = 0; i < count; i++) btn.click();
    return true;
  }
  return false;
}

function isVideoGenClass(classType) {
  if (!classType || typeof classType !== "string") return false;
  if (VIDEO_LATENT_GEN_CLASSES.has(classType)) return true;
  return /^(MiniMaxH3.*ToVideo|Wan.*ToVideo.*|Empty.*LatentVideo|LTXVImgToVideo)$/i.test(classType);
}

function patchVideoResolutionInPrompt(output) {
  if (!output || typeof output !== "object") return;

  const wbEntries = Object.entries(output).filter(([, e]) => e?.class_type === "TurbulabVideoWorkbench");
  if (wbEntries.length === 0) return;

  for (const [wbId, wbEntry] of wbEntries) {
    const liveGetter = mountedVideoNodes.get(String(wbId));
    if (typeof liveGetter === "function" && wbEntry.inputs) {
      wbEntry.inputs.state_json = liveGetter();
    }
  }

  const [primaryWbId, primaryWbEntry] = wbEntries[0];
  let parsedState = {};
  try {
    parsedState = JSON.parse(primaryWbEntry?.inputs?.state_json || "{}");
  } catch (_) {}
  const [targetW, targetH] = computeWH(parsedState.ratio || "3:4", parsedState.quality || "480p");

  let unpackId = null;
  for (const [nid, entry] of Object.entries(output)) {
    if (entry?.class_type === "TurbulabVideoWorkbenchUnpack") {
      const pipeLink = entry.inputs?.pipe;
      if (Array.isArray(pipeLink) && String(pipeLink[0]) === String(primaryWbId)) {
        unpackId = String(nid);
        break;
      }
      if (!unpackId) unpackId = String(nid);
    }
  }

  const wValue = unpackId ? [unpackId, 8] : targetW;
  const hValue = unpackId ? [unpackId, 9] : targetH;

  const resSelectorIds = new Set();
  for (const [nid, entry] of Object.entries(output)) {
    if (entry?.class_type === "ResolutionSelector") {
      resSelectorIds.add(String(nid));
    }
  }

  if (resSelectorIds.size > 0) {
    for (const [, entry] of Object.entries(output)) {
      if (!entry?.inputs || typeof entry.inputs !== "object") continue;
      for (const [inKey, inVal] of Object.entries(entry.inputs)) {
        if (Array.isArray(inVal) && inVal.length === 2 && resSelectorIds.has(String(inVal[0]))) {
          if (Number(inVal[1]) === 0) entry.inputs[inKey] = Array.isArray(wValue) ? [...wValue] : wValue;
          else if (Number(inVal[1]) === 1) entry.inputs[inKey] = Array.isArray(hValue) ? [...hValue] : hValue;
        }
      }
    }
  }

  for (const [, entry] of Object.entries(output)) {
    if (!entry?.inputs || typeof entry.inputs !== "object") continue;
    if (
      isVideoGenClass(entry.class_type) ||
      (entry.class_type === "LatentUpscale" &&
        typeof entry.inputs.width === "number" &&
        typeof entry.inputs.height === "number")
    ) {
      if ("width" in entry.inputs || "height" in entry.inputs) {
        entry.inputs.width = Array.isArray(wValue) ? [...wValue] : wValue;
        entry.inputs.height = Array.isArray(hValue) ? [...hValue] : hValue;
      }
    }
  }

  for (const [, sinkEntry] of Object.entries(output)) {
    if (!VIDEO_SINK_CLASSES.has(sinkEntry?.class_type) || !sinkEntry?.inputs) continue;
    const framesRef = sinkEntry.inputs.images || sinkEntry.inputs.video;
    if (Array.isArray(framesRef) && framesRef.length === 2) {
      const upstream = output[String(framesRef[0])];
      if (
        upstream &&
        (upstream.class_type === "ImageScale" || upstream.class_type === "ImageResizeKJ" || upstream.class_type === "ImageResize+") &&
        upstream.inputs &&
        typeof upstream.inputs.width === "number" &&
        typeof upstream.inputs.height === "number" &&
        upstream.inputs.width > 0 &&
        upstream.inputs.height > 0
      ) {
        upstream.inputs.width = Array.isArray(wValue) ? [...wValue] : wValue;
        upstream.inputs.height = Array.isArray(hValue) ? [...hValue] : hValue;
      }
    }
  }
}

function installVideoPromptPatcher() {
  if (videoPromptPatcherInstalled || !api || typeof api.queuePrompt !== "function") return;
  videoPromptPatcherInstalled = true;
  const origQueuePrompt = api.queuePrompt;
  api.queuePrompt = async function (number, promptData, ...rest) {
    try {
      if (promptData?.output) {
        patchVideoResolutionInPrompt(promptData.output);
      }
    } catch (err) {
      console.warn("[TURBULAB 视频工作台] Resolution enforcement warning:", err);
    }
    return origQueuePrompt.call(this, number, promptData, ...rest);
  };
}

function syncCanvasDownstreamResolution(wbNode, targetW, targetH) {
  const graph = wbNode?.graph || app?.graph;
  if (!graph || !Array.isArray(wbNode?.outputs)) return;

  const pipeOut = wbNode.outputs[0];
  if (!pipeOut || !Array.isArray(pipeOut.links)) return;

  for (const lid of pipeOut.links) {
    const link = graph.links?.[lid];
    if (!link) continue;
    const unpackNode = graph.getNodeById ? graph.getNodeById(link.target_id) : null;
    if (!unpackNode || unpackNode.comfyClass !== "TurbulabVideoWorkbenchUnpack") continue;

    const visitedTargets = new Set();
    if (Array.isArray(unpackNode.outputs)) {
      for (const out of unpackNode.outputs) {
        if (!Array.isArray(out?.links)) continue;
        for (const uLid of out.links) {
          const uLink = graph.links?.[uLid];
          if (uLink) visitedTargets.add(uLink.target_id);
        }
      }
    }

    for (const targetId of visitedTargets) {
      const targetNode = graph.getNodeById ? graph.getNodeById(targetId) : null;
      if (!targetNode) continue;

      if (Array.isArray(targetNode.inputs) && typeof unpackNode.connect === "function") {
        const wInIdx = targetNode.inputs.findIndex((inp) => inp?.name === "width");
        const hInIdx = targetNode.inputs.findIndex((inp) => inp?.name === "height");
        if (wInIdx >= 0 && targetNode.inputs[wInIdx].link == null) {
          try {
            unpackNode.connect(8, targetNode, wInIdx);
          } catch (_) {}
        }
        if (hInIdx >= 0 && targetNode.inputs[hInIdx].link == null) {
          try {
            unpackNode.connect(9, targetNode, hInIdx);
          } catch (_) {}
        }
      }

      if (Array.isArray(targetNode.widgets)) {
        for (const w of targetNode.widgets) {
          if (w?.name === "width") {
            w.value = targetW;
            if (typeof w.callback === "function") {
              try {
                w.callback(targetW);
              } catch (_) {}
            }
          } else if (w?.name === "height") {
            w.value = targetH;
            if (typeof w.callback === "function") {
              try {
                w.callback(targetH);
              } catch (_) {}
            }
          }
        }
      }
    }
  }
}

async function copyVideoFrameToClipboard(mediaEl) {
  if (!mediaEl) throw new Error("No media element");
  const w = mediaEl.videoWidth || mediaEl.naturalWidth || 0;
  const h = mediaEl.videoHeight || mediaEl.naturalHeight || 0;
  if (w <= 0 || h <= 0) throw new Error("Media not loaded");
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(mediaEl, 0, 0, w, h);
  const pngBlob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))), "image/png");
  });
  if (navigator.clipboard && window.ClipboardItem) {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
    return true;
  }
  throw new Error("Clipboard image API unavailable");
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
  return true;
}


let turbulabWheelGuardInstalled = false;
let turbulabSpacePanDown = false;

function panComfyCanvasBy(dx, dy) {
  const lgCanvas = app?.canvas;
  const ds = lgCanvas?.ds;
  if (!ds || !Array.isArray(ds.offset)) return false;
  const scale = ds.scale || 1;
  ds.offset[0] += dx / scale;
  ds.offset[1] += dy / scale;
  if (typeof ds.onredraw === "function") {
    try { ds.onredraw(ds); } catch (_) {}
  }
  lgCanvas.setDirty?.(true, true);
  return true;
}

function zoomComfyCanvasAt(clientX, clientY, deltaY) {
  const lgCanvas = app?.canvas;
  const ds = lgCanvas?.ds;
  const canvasEl = lgCanvas?.canvas || app?.canvasEl || document.getElementById("graph-canvas");
  if (!ds || !canvasEl) return false;
  const rect = canvasEl.getBoundingClientRect();
  const cx = clientX - rect.left;
  const cy = clientY - rect.top;
  const step = deltaY < 0 ? 1.1 : 1 / 1.1;
  const minScale = ds.min_scale ?? 0.1;
  const maxScale = ds.max_scale ?? 10;
  const nextScale = Math.max(minScale, Math.min(maxScale, (ds.scale || 1) * step));
  if (typeof ds.changeScale === "function") {
    ds.changeScale(nextScale, [cx, cy]);
  } else {
    const prev = ds.scale || 1;
    ds.scale = nextScale;
    ds.offset[0] += cx / nextScale - cx / prev;
    ds.offset[1] += cy / nextScale - cy / prev;
  }
  if (typeof ds.onredraw === "function") {
    try { ds.onredraw(ds); } catch (_) {}
  }
  lgCanvas.setDirty?.(true, true);
  return true;
}

function installTurbulabWheelGuard() {
  if (turbulabWheelGuardInstalled) return;
  turbulabWheelGuardInstalled = true;

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag !== "TEXTAREA" && tag !== "INPUT") turbulabSpacePanDown = true;
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") turbulabSpacePanDown = false;
  });
  window.addEventListener("blur", () => {
    turbulabSpacePanDown = false;
  });

  // Capture-phase wheel: scroll overflowing prompt textarea, otherwise directly zoom ComfyUI canvas
  window.addEventListener(
    "wheel",
    (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;
      const studioEl = target.closest(".tb-studio, .tbv-studio");
      if (!studioEl) return;

      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 28;
      else if (e.deltaMode === 2) dy *= 240;

      const ta = target.closest(".tb-textarea, .tbv-textarea");
      if (ta && !e.ctrlKey && !e.metaKey && ta.scrollHeight > ta.clientHeight + 1) {
        const atTop = ta.scrollTop <= 0 && dy < 0;
        const atBottom = ta.scrollTop + ta.clientHeight >= ta.scrollHeight - 1 && dy > 0;
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        if (!atTop && !atBottom) {
          ta.scrollTop += dy;
        }
        return;
      }

      // Everywhere else on the workbench card -> directly zoom ComfyUI canvas
      if (zoomComfyCanvasAt(e.clientX, e.clientY, dy)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      }
    },
    { capture: true, passive: false }
  );

  // Capture-phase middle-mouse (or Space + left-mouse) drag anywhere on the workbench -> 1:1 pan ComfyUI canvas
  const startPan = (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;
    const studioEl = target.closest(".tb-studio, .tbv-studio");
    if (!studioEl) return;

    const isMiddle = e.button === 1;
    const isSpaceLeft = e.button === 0 && turbulabSpacePanDown;
    if (!isMiddle && !isSpaceLeft) return;

    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();

    let lastX = e.clientX;
    let lastY = e.clientY;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = "grabbing";

    const onMove = (ev) => {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      panComfyCanvasBy(dx, dy);
    };
    const onEnd = () => {
      document.body.style.cursor = prevCursor;
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onEnd, true);
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("mouseup", onEnd, true);
  };

  window.addEventListener("pointerdown", startPan, { capture: true });
  // Prevent browser middle-click auto-scroll circle
  window.addEventListener(
    "mousedown",
    (e) => {
      if (e.button === 1 && e.target?.closest?.(".tb-studio, .tbv-studio")) {
        e.preventDefault();
      }
    },
    { capture: true }
  );
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .tbv-studio, .tbv-studio * {
      box-sizing: border-box;
      font-family: "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }

    /* ==============================================================
       DARK THEME — Pure Matte Carbon + Acid Neon Lime (#B8FF2C)
       ============================================================== */
    .tbv-studio {
      --tbv-bg: linear-gradient(180deg, #0c0c0d 0%, #070708 100%);
      --tbv-card-border: #202022;
      --tbv-card-shadow: 0 22px 54px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      --tbv-surface: #131315;
      --tbv-surface-border: #222225;
      --tbv-surface-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03);
      --tbv-well: #0b0b0c;
      --tbv-well-border: #1e1e21;
      --tbv-well-focus-border: rgba(184, 255, 44, 0.55);
      --tbv-well-focus-ring: 0 0 0 3px rgba(184, 255, 44, 0.12);
      --tbv-divider: #242427;

      --tbv-text: #f3f3f4;
      --tbv-text-sub: #8b8b90;
      --tbv-text-muted: #5a5a5f;

      --tbv-accent: #b5f22a;
      --tbv-accent-soft: rgba(181, 242, 42, 0.11);
      --tbv-accent-border: rgba(181, 242, 42, 0.38);
      --tbv-accent-ink: #09090a;
      --tbv-accent-glow: 0 0 10px rgba(181, 242, 42, 0.28);

      --tbv-seg-bg: #141416;
      --tbv-seg-border: #232326;
      --tbv-seg-active-bg: #202024;
      --tbv-seg-active-border: rgba(255, 255, 255, 0.16);
      --tbv-seg-active-text: #f5f5f7;

      --tbv-scroll-track: #101012;
      --tbv-scroll-thumb: #2f2f34;
      --tbv-scroll-thumb-hover: #b8ff2c;

      --tbv-stage-bg: #080809;
      --tbv-stage-border: #1e1e21;
      --tbv-slot-bg: #111113;
      --tbv-slot-border: #242428;

      --tbv-theme-track: #141416;
      --tbv-theme-border: #26262a;
      --tbv-theme-active-bg: #f2f3f5;
      --tbv-theme-active-text: #09090a;
      --tbv-theme-inactive-text: #7e7e84;

      --tbv-start-outer: #111113;
      --tbv-start-outer-border: #2a2a2e;
      --tbv-start-inner-border: rgba(255, 255, 255, 0.12);
      --tbv-start-text: #e8e8ec;
      --tbv-start-hover-border: rgba(184, 255, 44, 0.65);
      --tbv-start-hover-text: #b8ff2c;
      --tbv-start-shadow: 0 8px 22px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.06);

      --tbv-pop-bg: #121214;
      --tbv-pop-border: #2a2a2f;
      --tbv-pop-shadow: 0 14px 32px rgba(0, 0, 0, 0.72);

      --tbv-prog-off: #26272a;
      --tbv-prog-on: #f1f2f4;
      --tbv-prog-on-shadow: none;

      --tbv-btn-bg: #18181b;
      --tbv-btn-border: #2a2a2f;
      --tbv-btn-text: #dcdce0;
      --tbv-btn-hover: #222227;
      --tbv-btn-pri-bg: #f2f3f5;
      --tbv-btn-pri-text: #09090a;
      --tbv-btn-pri-hover: #ffffff;

      width: 960px;
      height: 760px;
      background: var(--tbv-bg);
      color: var(--tbv-text);
      border-radius: 20px;
      border: 1px solid var(--tbv-card-border);
      box-shadow: var(--tbv-card-shadow);
      padding: 14px 18px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      position: relative;
      overflow: hidden;
      user-select: none;
      transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
    }

    /* ==============================================================
       LIGHT THEME — Architectural Alabaster / Cool Stone
       ============================================================== */
    .tbv-studio[data-theme="light"] {
      --tbv-bg: linear-gradient(180deg, #f5f6f8 0%, #edeff2 100%);
      --tbv-card-border: #d5d8de;
      --tbv-card-shadow: 0 18px 44px rgba(18, 22, 30, 0.11), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      --tbv-surface: #ffffff;
      --tbv-surface-border: #dcdfe5;
      --tbv-surface-shadow: 0 1px 2px rgba(18, 22, 30, 0.03);
      --tbv-well: #f8f9fa;
      --tbv-well-border: #d8dbe2;
      --tbv-well-focus-border: #16171a;
      --tbv-well-focus-ring: 0 0 0 3px rgba(22, 23, 26, 0.08);
      --tbv-divider: #e0e3e9;

      --tbv-text: #16171a;
      --tbv-text-sub: #656871;
      --tbv-text-muted: #9397a1;

      --tbv-accent: #16171a;
      --tbv-accent-soft: rgba(22, 23, 26, 0.08);
      --tbv-accent-border: #16171a;
      --tbv-accent-ink: #ffffff;
      --tbv-accent-glow: 0 2px 8px rgba(22, 23, 26, 0.16);

      --tbv-seg-bg: #e7e9ee;
      --tbv-seg-border: #d7dae1;
      --tbv-seg-active-bg: #ffffff;
      --tbv-seg-active-border: #16171a;
      --tbv-seg-active-text: #16171a;

      --tbv-scroll-track: #eceef2;
      --tbv-scroll-thumb: #c0c4cd;
      --tbv-scroll-thumb-hover: #16171a;

      --tbv-stage-bg: #e6e8ec;
      --tbv-stage-border: #d5d8df;
      --tbv-slot-bg: #f7f8fa;
      --tbv-slot-border: #d5d8df;

      --tbv-theme-track: #e6e8ec;
      --tbv-theme-border: #d2d5dc;
      --tbv-theme-active-bg: #16171a;
      --tbv-theme-active-text: #ffffff;
      --tbv-theme-inactive-text: #656871;

      --tbv-start-outer: #16171a;
      --tbv-start-outer-border: #16171a;
      --tbv-start-inner-border: rgba(255, 255, 255, 0.22);
      --tbv-start-text: #f5f5f7;
      --tbv-start-hover-border: #000000;
      --tbv-start-hover-text: #ffffff;
      --tbv-start-shadow: 0 6px 16px rgba(18, 22, 30, 0.18);

      --tbv-pop-bg: #ffffff;
      --tbv-pop-border: #d4d7de;
      --tbv-pop-shadow: 0 12px 28px rgba(18, 22, 30, 0.16);

      --tbv-prog-off: #d6d9e0;
      --tbv-prog-on: #16171a;
      --tbv-prog-on-shadow: none;

      --tbv-btn-bg: #ffffff;
      --tbv-btn-border: #d4d7de;
      --tbv-btn-text: #16171a;
      --tbv-btn-hover: #eff1f4;
      --tbv-btn-pri-bg: #16171a;
      --tbv-btn-pri-text: #ffffff;
      --tbv-btn-pri-hover: #2b2d33;
    }

    /* TOP STUDIO HEADER BAR */
    .tbv-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--tbv-divider);
      flex-shrink: 0;
      gap: 12px;
      position: relative;
      z-index: 30;
    }
    .tbv-brand {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .tbv-brand-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--tbv-accent);
      box-shadow: var(--tbv-accent-glow);
      flex-shrink: 0;
    }
    .tbv-brand-title {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: var(--tbv-text);
      text-transform: uppercase;
    }
    .tbv-brand-sub {
      font-size: 10.5px;
      font-weight: 500;
      letter-spacing: 0.06em;
      color: var(--tbv-text-sub);
      padding-left: 8px;
      border-left: 1px solid var(--tbv-divider);
    }
    .tbv-topbar-controls {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    /* Theme Switcher Capsule (Ref Image 5) */
    .tbv-theme-switch {
      display: inline-flex;
      align-items: center;
      padding: 3px;
      border-radius: 999px;
      background: var(--tbv-theme-track);
      border: 1px solid var(--tbv-theme-border);
      gap: 2px;
      height: 34px;
    }
    .tbv-theme-opt {
      height: 26px;
      padding: 0 11px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--tbv-theme-inactive-text);
      font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.08em;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
    }
    .tbv-theme-opt svg {
      width: 12px;
      height: 12px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tbv-theme-opt:hover:not(.active) {
      color: var(--tbv-text);
    }
    .tbv-theme-opt.active {
      background: var(--tbv-theme-active-bg);
      color: var(--tbv-theme-active-text);
      box-shadow: var(--tbv-accent-glow);
    }

    /* Double-Bezel START Button + Hover Batch Drawer (Ref Image 10) */
    .tbv-start-wrap {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: flex-end;
    }
    .tbv-start-btn {
      position: relative;
      height: 36px;
      min-width: 112px;
      padding: 0 24px;
      border-radius: 999px;
      border: 1px solid var(--tbv-start-outer-border);
      background: var(--tbv-start-outer);
      color: var(--tbv-start-text);
      font-family: "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13px;
      font-weight: 500;
      letter-spacing: 0.08em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: var(--tbv-start-shadow);
      transition: border-color 0.16s ease, color 0.16s ease, transform 0.12s ease, box-shadow 0.18s ease;
    }
    .tbv-start-btn::after {
      content: "";
      position: absolute;
      inset: 3px;
      border-radius: 999px;
      border: 1px solid var(--tbv-start-inner-border);
      pointer-events: none;
      transition: border-color 0.16s ease;
    }
    .tbv-start-btn:hover {
      border-color: var(--tbv-start-hover-border);
      color: var(--tbv-start-hover-text);
      box-shadow: var(--tbv-start-shadow), var(--tbv-accent-glow);
    }
    .tbv-start-btn:hover::after {
      border-color: var(--tbv-start-hover-border);
    }
    .tbv-start-btn:active {
      transform: scale(0.97);
    }
    .tbv-start-btn.running {
      border-color: var(--tbv-accent);
      color: var(--tbv-accent);
      animation: tbv-start-pulse 1.5s ease-in-out infinite;
    }
    .tbv-studio[data-theme="light"] .tbv-start-btn.running {
      color: #ffffff;
      box-shadow: 0 0 0 3px rgba(22, 23, 26, 0.16);
    }
    @keyframes tbv-start-pulse {
      0%, 100% { box-shadow: var(--tbv-start-shadow), 0 0 0 0 rgba(184, 255, 44, 0.35); }
      50% { box-shadow: var(--tbv-start-shadow), 0 0 18px 2px rgba(184, 255, 44, 0.32); }
    }

    .tbv-batch-pop {
      position: absolute;
      top: 100%;
      right: 0;
      padding-top: 6px;
      opacity: 0;
      pointer-events: none;
      transform: translateY(-4px);
      transition: opacity 0.16s ease, transform 0.16s ease;
      z-index: 60;
    }
    .tbv-start-wrap:hover .tbv-batch-pop,
    .tbv-start-wrap:focus-within .tbv-batch-pop {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0);
    }
    .tbv-batch-card {
      background: var(--tbv-pop-bg);
      border: 1px solid var(--tbv-pop-border);
      border-radius: 12px;
      padding: 8px 10px;
      box-shadow: var(--tbv-pop-shadow);
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .tbv-batch-label {
      font-size: 11px;
      font-weight: 500;
      color: var(--tbv-text-sub);
    }
    .tbv-batch-ctrl {
      display: inline-flex;
      align-items: center;
      background: var(--tbv-well);
      border: 1px solid var(--tbv-well-border);
      border-radius: 8px;
      overflow: hidden;
      height: 26px;
    }
    .tbv-batch-step {
      width: 24px;
      height: 100%;
      border: none;
      background: transparent;
      color: var(--tbv-text-sub);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .tbv-batch-step:hover {
      background: var(--tbv-accent-soft);
      color: var(--tbv-accent);
    }
    .tbv-batch-input {
      width: 34px;
      height: 100%;
      border: none;
      border-left: 1px solid var(--tbv-well-border);
      border-right: 1px solid var(--tbv-well-border);
      background: transparent;
      color: var(--tbv-text);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      text-align: center;
      outline: none;
      -moz-appearance: textfield;
    }
    .tbv-batch-input::-webkit-inner-spin-button,
    .tbv-batch-input::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }

    /* MAIN TWO-COLUMN AREA */
    .tbv-main {
      flex: 1;
      min-height: 0;
      display: flex;
      gap: 18px;
    }
    .tbv-left {
      width: 400px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-height: 0;
    }
    .tbv-right {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    /* Reference Images Grid */
    .tbv-grid6 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      flex-shrink: 0;
    }
    .tbv-slot {
      position: relative;
      height: 92px;
      border-radius: 12px;
      border: 1px solid var(--tbv-slot-border);
      background: var(--tbv-slot-bg);
      overflow: hidden;
      transition: border-color 0.16s ease;
    }
    .tbv-grid6.compact .tbv-slot {
      height: 76px;
    }
    .tbv-slot.has-img:hover {
      border-color: var(--tbv-accent-border);
    }
    .tbv-slot.disabled img {
      opacity: 0.25;
      filter: grayscale(1);
    }
    .tbv-slot img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      cursor: pointer;
    }
    .tbv-slot-badge {
      position: absolute;
      top: 6px;
      left: 6px;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(8, 8, 9, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #f3f3f4;
      font-size: 10px;
      font-weight: 600;
      backdrop-filter: blur(8px);
      pointer-events: none;
    }
    .tbv-slot-tools {
      position: absolute;
      top: 6px;
      right: 6px;
      display: flex;
      gap: 4px;
    }
    .tbv-icon-btn {
      width: 21px;
      height: 21px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(10, 10, 12, 0.78);
      color: #f3f3f4;
      font-size: 11px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(8px);
      transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
    }
    .tbv-icon-btn:hover {
      background: #b8ff2c;
      border-color: #b8ff2c;
      color: #09090a;
    }
    .tbv-icon-btn.off {
      color: #6b6b72;
    }
    .tbv-add-slot {
      border: 1px dashed var(--tbv-slot-border);
      background: var(--tbv-well);
      color: var(--tbv-text-sub);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      font-size: 11px;
      transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;
    }
    .tbv-add-slot:hover {
      border-color: var(--tbv-accent-border);
      color: var(--tbv-text);
      background: var(--tbv-surface);
    }
    .tbv-add-slot.dragover {
      border-color: var(--tbv-accent);
      background: var(--tbv-accent-soft);
      color: var(--tbv-accent);
    }
    .tbv-add-plus {
      font-size: 18px;
      line-height: 1;
    }

    /* Prompt Box with Ref Image 3 Scrollbar */
    .tbv-prompt-section {
      flex: 1;
      min-height: 104px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tbv-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .tbv-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--tbv-text);
      letter-spacing: 0.02em;
    }
    .tbv-sub-hint {
      font-size: 11px;
      color: var(--tbv-text-sub);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-variant-numeric: tabular-nums;
    }
    .tbv-clear-btn {
      border: none;
      background: transparent;
      color: var(--tbv-text-sub);
      font-size: 11px;
      cursor: pointer;
      padding: 2px 5px;
      border-radius: 6px;
      transition: color 0.14s ease, background 0.14s ease;
    }
    .tbv-clear-btn:hover {
      color: var(--tbv-text);
      background: var(--tbv-accent-soft);
    }
    .tbv-textarea {
      flex: 1;
      width: 100%;
      min-height: 82px;
      resize: none;
      border-radius: 12px;
      border: 1px solid var(--tbv-well-border);
      background: var(--tbv-well);
      color: var(--tbv-text);
      padding: 11px 12px;
      font-size: 13px;
      line-height: 1.58;
      outline: none;
      overflow-y: scroll;
      scrollbar-gutter: stable;
      scrollbar-width: thin;
      scrollbar-color: var(--tbv-scroll-thumb) var(--tbv-scroll-track);
      user-select: text;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .tbv-textarea::placeholder {
      color: var(--tbv-text-muted);
    }
    .tbv-textarea:focus {
      border-color: var(--tbv-well-focus-border);
      box-shadow: var(--tbv-well-focus-ring);
    }
    .tbv-textarea::-webkit-scrollbar {
      width: 8px;
    }
    .tbv-textarea::-webkit-scrollbar-track {
      background: var(--tbv-scroll-track);
      border-radius: 999px;
      margin: 6px 0;
    }
    .tbv-textarea::-webkit-scrollbar-thumb {
      background: var(--tbv-scroll-thumb);
      border-radius: 999px;
      border: 2px solid var(--tbv-scroll-track);
    }
    .tbv-textarea::-webkit-scrollbar-thumb:hover {
      background: var(--tbv-scroll-thumb-hover);
    }

    
    /* Precision Camera-Dial Duration Ruler (Seconds: 3s-15s slider + 1-20s free input) */
    .tbv-sec-head-right {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .tbv-sec-mini-pills {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: 7px;
      background: var(--tbv-seg-bg);
      border: 1px solid var(--tbv-seg-border);
      gap: 1px;
    }
    .tbv-sec-mini-btn {
      height: 20px;
      padding: 0 6px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--tbv-text-sub);
      font-size: 10px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.12s ease;
    }
    .tbv-sec-mini-btn:hover:not(.active) {
      color: var(--tbv-text);
    }
    .tbv-sec-mini-btn.active {
      background: var(--tbv-seg-active-bg);
      border-color: var(--tbv-seg-active-border);
      color: var(--tbv-seg-active-text);
    }
    .tbv-sec-input {
      width: 44px;
      height: 22px;
      border-radius: 6px;
      border: 1px solid var(--tbv-well-border);
      background: var(--tbv-well);
      color: var(--tbv-accent);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 11.5px;
      font-weight: 600;
      text-align: center;
      outline: none;
      -moz-appearance: textfield;
    }
    .tbv-sec-input:focus {
      border-color: var(--tbv-well-focus-border);
    }
    .tbv-sec-input::-webkit-inner-spin-button,
    .tbv-sec-input::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    .tbv-sec-unit {
      font-size: 11px;
      color: var(--tbv-text-sub);
    }
    .tbv-ruler-wrap {
      position: relative;
      margin-top: 5px;
      height: 26px;
      border-radius: 10px;
      background: var(--tbv-well);
      border: 1px solid var(--tbv-well-border);
      padding: 0 14px;
      display: flex;
      align-items: center;
      cursor: ew-resize;
      touch-action: none;
      overflow: hidden;
    }
    .tbv-ruler-ticks {
      position: absolute;
      inset: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      pointer-events: none;
      -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
      mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
    }
    .tbv-ruler-tick {
      width: 1.5px;
      height: 9px;
      border-radius: 1px;
      background: rgba(255, 255, 255, 0.15);
    }
    .tbv-ruler-tick.major {
      height: 14px;
      background: rgba(255, 255, 255, 0.36);
    }
    .tbv-ruler-tick.near {
      background: rgba(255, 255, 255, 0.55);
    }
    .tbv-studio[data-theme="light"] .tbv-ruler-tick {
      background: rgba(22, 23, 26, 0.16);
    }
    .tbv-studio[data-theme="light"] .tbv-ruler-tick.major {
      background: rgba(22, 23, 26, 0.42);
    }
    .tbv-studio[data-theme="light"] .tbv-ruler-tick.near {
      background: rgba(22, 23, 26, 0.65);
    }
    .tbv-ruler-dot {
      position: absolute;
      top: 3px;
      width: 4.5px;
      height: 4.5px;
      border-radius: 50%;
      background: var(--tbv-accent);
      box-shadow: var(--tbv-accent-glow);
      transform: translateX(-50%);
      pointer-events: none;
      z-index: 4;
    }
    .tbv-ruler-needle {
      position: absolute;
      top: 50%;
      width: 2px;
      height: 14px;
      border-radius: 999px;
      background: #f5f5f7;
      transform: translate(-50%, -44%);
      pointer-events: none;
      z-index: 3;
    }
    .tbv-ruler-needle::before,
    .tbv-ruler-needle::after {
      content: "";
      position: absolute;
      left: 50%;
      width: 4px;
      height: 1.5px;
      border-radius: 999px;
      background: inherit;
      transform: translateX(-50%);
    }
    .tbv-ruler-needle::before { top: 0; }
    .tbv-ruler-needle::after { bottom: 0; }
    .tbv-studio[data-theme="light"] .tbv-ruler-needle {
      background: #16171a;
    }
    .tbv-sec-pills {
      margin-top: 6px;
    }
    .tbv-sec-pills .tbv-seg-item {
      height: 26px;
      font-size: 11px;
    }

    /* Hardware Cards & Ref Image 3 Segmented Controls */
    .tbv-card {
      background: var(--tbv-surface);
      border: 1px solid var(--tbv-surface-border);
      box-shadow: var(--tbv-surface-shadow);
      border-radius: 12px;
      padding: 7px 10px;
      flex-shrink: 0;
    }
    .tbv-param-divider {
      height: 1px;
      background: var(--tbv-divider);
      margin: 7px 0;
    }
    .tbv-seg-bar {
      display: flex;
      align-items: stretch;
      margin-top: 5px;
      padding: 2px;
      border-radius: 9px;
      background: var(--tbv-seg-bg);
      border: 1px solid var(--tbv-seg-border);
    }
    .tbv-seg-item {
      flex: 1;
      height: 26px;
      border: 1px solid transparent;
      border-radius: 7px;
      background: transparent;
      color: var(--tbv-text-sub);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      position: relative;
      transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
    }
    .tbv-seg-item svg {
      width: 13px;
      height: 13px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.7;
      flex-shrink: 0;
    }
    .tbv-seg-item + .tbv-seg-item::before {
      content: "";
      position: absolute;
      left: -1px;
      top: 7px;
      bottom: 7px;
      width: 1px;
      background: var(--tbv-divider);
      pointer-events: none;
    }
    .tbv-seg-item.active::before,
    .tbv-seg-item.active + .tbv-seg-item::before {
      opacity: 0;
    }
    .tbv-seg-item:hover:not(.active) {
      color: var(--tbv-text);
    }
    .tbv-seg-item.active {
      background: var(--tbv-seg-active-bg);
      border-color: var(--tbv-seg-active-border);
      color: var(--tbv-seg-active-text);
    }
    .tbv-q-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      line-height: 1.15;
    }
    .tbv-q-tag {
      font-size: 9px;
      font-weight: 500;
      opacity: 0.72;
    }

    /* RIGHT COLUMN: Video Preview Stage */
    .tbv-right-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .tbv-spec-pill {
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--tbv-seg-bg);
      border: 1px solid var(--tbv-seg-border);
      color: var(--tbv-accent);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 11px;
      font-weight: 600;
    }
    .tbv-stage {
      flex: 1;
      min-height: 0;
      border-radius: 14px;
      border: 1px solid var(--tbv-stage-border);
      background: var(--tbv-stage-bg);
      position: relative;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tbv-empty-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      color: var(--tbv-text-muted);
      font-size: 12.5px;
      text-align: center;
      padding: 20px;
    }
    .tbv-empty-stage svg {
      width: 34px;
      height: 34px;
      stroke: var(--tbv-text-muted);
      fill: none;
      stroke-width: 1.4;
      opacity: 0.7;
    }
    .tbv-video, .tbv-gif {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
      background: #000000;
    }

    /* Result Bar */
    .tbv-result-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 11px;
      border-radius: 12px;
      background: var(--tbv-surface);
      border: 1px solid var(--tbv-surface-border);
      flex-shrink: 0;
    }
    .tbv-file-info {
      font-size: 11px;
      color: var(--tbv-text-sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .tbv-result-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-shrink: 0;
    }
    .tbv-action-btn {
      height: 29px;
      padding: 0 11px;
      border-radius: 8px;
      border: 1px solid var(--tbv-btn-border);
      background: var(--tbv-btn-bg);
      color: var(--tbv-btn-text);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.14s ease;
    }
    .tbv-action-btn:hover:not(:disabled) {
      background: var(--tbv-btn-hover);
      border-color: var(--tbv-accent-border);
    }
    .tbv-action-btn.primary {
      background: var(--tbv-btn-pri-bg);
      border-color: var(--tbv-btn-pri-bg);
      color: var(--tbv-btn-pri-text);
    }
    .tbv-action-btn.primary:hover:not(:disabled) {
      background: var(--tbv-btn-pri-hover);
    }
    .tbv-action-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    /* BOTTOM SEGMENTED PROGRESS BAR (Strict Ref Image 3 Piano-Key Bars) */
    .tbv-prog-dock {
      flex-shrink: 0;
      padding: 10px 14px 12px;
      border-radius: 14px;
      background: var(--tbv-surface);
      border: 1px solid var(--tbv-surface-border);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .tbv-prog-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .tbv-prog-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .tbv-prog-pct {
      font-family: "Inter", "SF Pro Display", -apple-system, sans-serif;
      font-size: 20px;
      font-weight: 500;
      line-height: 1;
      color: var(--tbv-text);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.03em;
    }
    .tbv-prog-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--tbv-divider);
      background: var(--tbv-well);
      color: var(--tbv-text-sub);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 10.5px;
      font-weight: 500;
    }
    .tbv-prog-pill-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--tbv-accent);
      box-shadow: var(--tbv-accent-glow);
    }
    .tbv-prog-status {
      font-size: 11px;
      font-weight: 400;
      color: var(--tbv-text-muted);
    }
    .tbv-prog-hint {
      font-size: 10.5px;
      color: var(--tbv-text-muted);
    }
    .tbv-prog-bars {
      display: grid;
      grid-template-columns: repeat(${PROGRESS_SEGMENTS}, minmax(0, 1fr));
      gap: 2px;
      height: 24px;
    }
    .tbv-prog-seg {
      border-radius: 2px;
      background: var(--tbv-prog-off);
      transition: background 0.14s ease;
    }
    .tbv-prog-seg.filled {
      background: var(--tbv-prog-on);
    }

    /* CUSTOM RIGHT-CLICK CONTEXT MENU & TOAST */
    .tbv-ctx-menu {
      position: fixed;
      min-width: 170px;
      padding: 5px;
      border-radius: 12px;
      background: #141416;
      border: 1px solid #2b2b30;
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.72);
      z-index: 99999;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-family: "Inter", -apple-system, "PingFang SC", sans-serif;
    }
    .tbv-ctx-menu[data-theme="light"] {
      background: #ffffff;
      border-color: #d4d7de;
      box-shadow: 0 14px 32px rgba(18, 22, 30, 0.18);
    }
    .tbv-ctx-item {
      height: 31px;
      padding: 0 10px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: #f3f3f4;
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .tbv-ctx-menu[data-theme="light"] .tbv-ctx-item {
      color: #16171a;
    }
    .tbv-ctx-item:hover {
      background: rgba(184, 255, 44, 0.16);
      color: #b8ff2c;
    }
    .tbv-ctx-menu[data-theme="light"] .tbv-ctx-item:hover {
      background: #16171a;
      color: #ffffff;
    }
    .tbv-ctx-kbd {
      font-size: 10px;
      opacity: 0.55;
      font-family: ui-monospace, Menlo, monospace;
    }

    .tbv-toast {
      position: absolute;
      top: 56px;
      left: 50%;
      transform: translateX(-50%) translateY(-6px);
      padding: 6px 14px;
      border-radius: 999px;
      background: var(--tbv-accent);
      color: var(--tbv-accent-ink);
      font-size: 11.5px;
      font-weight: 600;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease, transform 0.18s ease;
      z-index: 80;
      white-space: nowrap;
    }
    
    /* Full-Card Green Dashed Drop Overlay */
    .tbv-drop-overlay {
      position: absolute;
      inset: 8px;
      border-radius: 16px;
      border: 2px dashed var(--tbv-accent);
      background: rgba(8, 10, 8, 0.78);
      backdrop-filter: blur(6px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      opacity: 0;
      pointer-events: none;
      transform: scale(0.99);
      transition: opacity 0.14s ease, transform 0.14s ease;
      z-index: 90;
    }
    .tbv-studio[data-theme="light"] .tbv-drop-overlay {
      background: rgba(244, 247, 240, 0.86);
      border-color: #2f9e18;
    }
    .tbv-drop-overlay.active {
      opacity: 1;
      transform: scale(1);
    }
    .tbv-drop-icon {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1.5px solid var(--tbv-accent);
      background: rgba(181, 242, 42, 0.12);
      color: var(--tbv-accent);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tbv-studio[data-theme="light"] .tbv-drop-icon {
      border-color: #2f9e18;
      background: rgba(47, 158, 24, 0.12);
      color: #2f9e18;
    }
    .tbv-drop-icon svg {
      width: 22px;
      height: 22px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tbv-drop-title {
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: var(--tbv-accent);
    }
    .tbv-studio[data-theme="light"] .tbv-drop-title {
      color: #1f7a0f;
    }

    .tbv-drop-overlay.is-full {
      border-color: #ff453a;
      background: rgba(24, 8, 9, 0.82);
    }
    .tbv-studio[data-theme="light"] .tbv-drop-overlay.is-full {
      border-color: #e03131;
      background: rgba(255, 242, 242, 0.90);
    }
    .tbv-drop-overlay.is-full .tbv-drop-icon {
      border-color: #ff453a;
      background: rgba(255, 69, 58, 0.14);
      color: #ff453a;
    }
    .tbv-drop-overlay.is-full .tbv-drop-title {
      color: #ff453a;
    }
    .tbv-studio[data-theme="light"] .tbv-drop-overlay.is-full .tbv-drop-title {
      color: #c92a2a;
    }

    /* Per-slot direct drag-to-replace highlight */
    .tbv-slot.has-img.replace-over {
      border: 2px dashed var(--tbv-accent) !important;
      box-shadow: 0 0 0 3px rgba(181, 242, 42, 0.22);
    }
    .tbv-slot-replace-mask {
      position: absolute;
      inset: 0;
      background: rgba(8, 10, 8, 0.76);
      backdrop-filter: blur(4px);
      color: var(--tbv-accent);
      font-size: 11px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 6px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.12s ease;
      z-index: 8;
    }
    .tbv-studio[data-theme="light"] .tbv-slot-replace-mask {
      background: rgba(244, 248, 240, 0.88);
      color: #1f7a0f;
    }
    .tbv-slot.has-img.replace-over .tbv-slot-replace-mask {
      opacity: 1;
    }

    .tbv-drop-sub {
      font-size: 11.5px;
      color: var(--tbv-text-sub);
    }

    .tbv-toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  `;
  document.head.appendChild(style);
}

function buildViewUrl(info) {
  if (!info || !info.filename) return "";
  const params = new URLSearchParams({
    filename: info.filename,
    type: info.type || "output",
  });
  if (info.subfolder) params.set("subfolder", info.subfolder);
  if (info._ts) params.set("t", String(info._ts));
  return api.apiURL(`/view?${params.toString()}`);
}

function buildInputImgUrl(name) {
  if (!name) return "";
  const params = new URLSearchParams({ filename: name, type: "input" });
  return api.apiURL(`/view?${params.toString()}`);
}


function extractImageUrlsFromDataTransfer(dt) {
  if (!dt) return [];
  const urls = [];
  const seen = new Set();
  const pushUrl = (raw) => {
    if (!raw || typeof raw !== "string") return;
    const cleaned = raw.trim().replace(/^["']|["']$/g, "");
    if (!cleaned || cleaned.startsWith("#") || seen.has(cleaned)) return;
    if (/^(https?:\/\/|\/|blob:|data:image\/)/i.test(cleaned)) {
      seen.add(cleaned);
      urls.push(cleaned);
    }
  };

  const html = dt.getData("text/html") || "";
  if (html) {
    const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
    let m;
    while ((m = imgRegex.exec(html)) !== null) {
      pushUrl(m[1].replace(/&amp;/g, "&"));
    }
  }

  const uriList = dt.getData("text/uri-list") || "";
  if (uriList) {
    for (const line of uriList.split(/\r?\n/)) {
      pushUrl(line);
    }
  }

  for (const mime of ["application/json", "text/plain"]) {
    const raw = (dt.getData(mime) || "").trim();
    if (!raw) continue;
    if (raw.startsWith("{") || raw.startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          if (item.url) pushUrl(item.url);
          if (item.preview_url) pushUrl(item.preview_url);
          if (item.src) pushUrl(item.src);
          if (item.filename) {
            const params = new URLSearchParams({
              filename: item.filename,
              type: item.type || "output",
            });
            if (item.subfolder) params.set("subfolder", item.subfolder);
            pushUrl(api.apiURL(`/view?${params.toString()}`));
          }
        }
      } catch (_) {}
    } else if (/^(https?:\/\/|\/api\/|\/view\?|blob:|data:image\/)/i.test(raw)) {
      pushUrl(raw);
    }
  }

  return urls;
}

async function fetchUrlAsImageFile(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Fetch asset failed (${resp.status})`);
  const blob = await resp.blob();
  if (!blob.type.startsWith("image/") && !/\.(png|jpe?g|webp|bmp|gif)(\?|$)/i.test(url)) {
    throw new Error("Dragged asset is not an image");
  }
  let fname = `asset_${Date.now()}.png`;
  try {
    const u = new URL(url, window.location.origin);
    const qName = u.searchParams.get("filename");
    if (qName) fname = qName.split("/").pop();
    else {
      const seg = u.pathname.split("/").filter(Boolean).pop();
      if (seg && /\.(png|jpe?g|webp|bmp|gif)$/i.test(seg)) fname = seg;
    }
  } catch (_) {}
  return new File([blob], fname, { type: blob.type || "image/png" });
}

function isLikelyImageDrag(dt) {
  if (!dt) return false;
  const types = Array.from(dt.types || []);
  return types.some((t) =>
    t === "Files" ||
    t === "text/uri-list" ||
    t === "text/html" ||
    t === "application/json" ||
    t.toLowerCase().includes("comfy") ||
    t.toLowerCase().includes("asset")
  );
}

async function uploadImageToComfy(file) {
  const body = new FormData();
  body.append("image", file, file.name || `upload_${Date.now()}.png`);
  body.append("type", "input");
  const resp = await api.fetchApi("/upload/image", { method: "POST", body });
  if (!resp.ok) throw new Error(`Upload failed (${resp.status})`);
  const data = await resp.json();
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

let activeVideoCtxMenu = null;
function closeVideoCtxMenu() {
  if (activeVideoCtxMenu) {
    activeVideoCtxMenu.remove();
    activeVideoCtxMenu = null;
  }
}

function showVideoContextMenu(x, y, theme, items) {
  closeVideoCtxMenu();
  const menu = document.createElement("div");
  menu.className = "tbv-ctx-menu";
  menu.dataset.theme = theme;

  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tbv-ctx-item";
    const span = document.createElement("span");
    span.textContent = item.label;
    btn.appendChild(span);
    if (item.kbd) {
      const kbd = document.createElement("span");
      kbd.className = "tbv-ctx-kbd";
      kbd.textContent = item.kbd;
      btn.appendChild(kbd);
    }
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      closeVideoCtxMenu();
      await item.action();
    });
    menu.appendChild(btn);
  }

  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const clampedX = Math.min(x, window.innerWidth - rect.width - 10);
  const clampedY = Math.min(y, window.innerHeight - rect.height - 10);
  menu.style.left = `${Math.max(8, clampedX)}px`;
  menu.style.top = `${Math.max(8, clampedY)}px`;
  activeVideoCtxMenu = menu;

  const dismiss = (ev) => {
    if (menu.contains(ev.target)) return;
    closeVideoCtxMenu();
    window.removeEventListener("pointerdown", dismiss, true);
    window.removeEventListener("keydown", onKey, true);
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") {
      closeVideoCtxMenu();
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", onKey, true);
    }
  };
  setTimeout(() => {
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", onKey, true);
  }, 0);
}

function mountVideoWorkbenchUI(node) {
  installTurbulabWheelGuard();
  injectStyles();
  registerVideoListener();
  installVideoPromptPatcher();
  installComfyThemeWatcher();

  const stateWidget = node.widgets?.find((w) => w.name === "state_json");
  if (!stateWidget) return;

  stateWidget.type = "hidden";
  stateWidget.computeSize = () => [0, -4];
  stateWidget.draw = () => {};
  stateWidget.serializeValue = () => stateWidget.value;

  const clampSec = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 5;
    return Math.round(Math.max(1, Math.min(20, n)) * 10) / 10;
  };

  let state = {
    images: [],
    prompt: "",
    seconds: 5,
    ratio: "3:4",
    quality: "480p",
    theme: getSavedTheme(),
    batch_count: 1,
    last_video: null,
  };
  let decodedDims = null;
  let currentMediaEl = null;

  const loadFromWidget = () => {
    try {
      const parsed = JSON.parse(stateWidget.value || "{}");
      state = {
        images: Array.isArray(parsed.images) ? parsed.images.slice(0, 6) : [],
        prompt: typeof parsed.prompt === "string" ? parsed.prompt : "",
        seconds: clampSec(parsed.seconds ?? 5),
        ratio: RATIO_NUM[parsed.ratio] ? parsed.ratio : "3:4",
        quality: QUALITIES.some((q) => q.key === String(parsed.quality || "").toLowerCase())
          ? String(parsed.quality).toLowerCase()
          : "480p",
        theme: normalizeTheme(parsed.theme),
        batch_count: Math.max(1, Math.min(16, Math.round(Number(parsed.batch_count) || 1))),
        last_video: parsed.last_video || null,
      };
    } catch (_) {
      state = {
        images: [],
        prompt: "",
        seconds: 5,
        ratio: "3:4",
        quality: "480p",
        theme: getSavedTheme(),
        batch_count: 1,
        last_video: null,
      };
    }
  };
  loadFromWidget();

  const syncState = (healDownstream = false) => {
    const jsonStr = JSON.stringify(state);
    stateWidget.value = jsonStr;
    if (Array.isArray(node.widgets_values) && Array.isArray(node.widgets)) {
      const wIdx = node.widgets.indexOf(stateWidget);
      if (wIdx >= 0) node.widgets_values[wIdx] = jsonStr;
    }
    if (typeof stateWidget.callback === "function") {
      try {
        stateWidget.callback(jsonStr);
      } catch (_) {}
    }
    if (node.id != null) {
      mountedVideoNodes.set(String(node.id), () => JSON.stringify(state));
    }
    if (healDownstream) {
      const [tw, th] = computeWH(state.ratio, state.quality);
      syncCanvasDownstreamResolution(node, tw, th);
    }
    node.setDirtyCanvas(true, true);
  };

  const studio = document.createElement("div");
  studio.className = "tbv-studio";
  studio.dataset.theme = state.theme;
  studio.tabIndex = -1;
  studio.addEventListener("pointerdown", (e) => {
    if (e.button === 1) return;
    e.stopPropagation();
  });
  studio.addEventListener("mousedown", (e) => {
    if (e.button === 2) e.stopPropagation();
  });

  const toastEl = document.createElement("div");
  toastEl.className = "tbv-toast";
  studio.appendChild(toastEl);
  let toastTimer = null;
  const showToast = (msg) => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1800);
  };

  // ===== TOP STUDIO HEADER BAR =====
  const topbar = document.createElement("div");
  topbar.className = "tbv-topbar";

  const brand = document.createElement("div");
  brand.className = "tbv-brand";
  brand.innerHTML = `<span class="tbv-brand-dot"></span><span class="tbv-brand-title">TURBULAB</span><span class="tbv-brand-sub">VIDEO STUDIO</span>`;
  topbar.appendChild(brand);

  const topControls = document.createElement("div");
  topControls.className = "tbv-topbar-controls";

  // Theme Switcher Capsule (Ref Image 5 + Bi-Directional ComfyUI Linkage)
  const themeSwitch = document.createElement("div");
  themeSwitch.className = "tbv-theme-switch";
  themeSwitch.title = "切换暗黑 / 白天模式（同步联动 ComfyUI 主题）";

  const darkBtn = document.createElement("button");
  darkBtn.type = "button";
  darkBtn.className = "tbv-theme-opt";
  darkBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z"/></svg><span>DARK</span>`;

  const lightBtn = document.createElement("button");
  lightBtn.type = "button";
  lightBtn.className = "tbv-theme-opt";
  lightBtn.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg><span>LIGHT</span>`;

  const syncThemeUI = () => {
    studio.dataset.theme = state.theme;
    darkBtn.classList.toggle("active", state.theme === "dark");
    lightBtn.classList.toggle("active", state.theme === "light");
  };

  darkBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.theme = "dark";
    syncThemeUI();
    syncState(false);
    broadcastThemeChange("dark", true);
  });
  lightBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.theme = "light";
    syncThemeUI();
    syncState(false);
    broadcastThemeChange("light", true);
  });
  themeSwitch.appendChild(darkBtn);
  themeSwitch.appendChild(lightBtn);
  topControls.appendChild(themeSwitch);

  // Double-Bezel START Button + Hover Batch Count Popover (Ref Image 10)
  const startWrap = document.createElement("div");
  startWrap.className = "tbv-start-wrap";

  const startBtn = document.createElement("button");
  startBtn.type = "button";
  startBtn.className = "tbv-start-btn";
  startBtn.textContent = "START";
  startBtn.title = "点击运行（悬停可修改单次生成数量）";
  startBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    syncState(true);
    const ok = await triggerComfyRun(state.batch_count);
    if (ok) {
      showToast(state.batch_count > 1 ? `已提交 ${state.batch_count} 条视频任务` : "已启动视频生成");
    }
  });
  startWrap.appendChild(startBtn);

  const batchPop = document.createElement("div");
  batchPop.className = "tbv-batch-pop";
  const batchCard = document.createElement("div");
  batchCard.className = "tbv-batch-card";
  const batchLabel = document.createElement("span");
  batchLabel.className = "tbv-batch-label";
  batchLabel.textContent = "单次数量";
  const batchCtrl = document.createElement("div");
  batchCtrl.className = "tbv-batch-ctrl";

  const minusBtn = document.createElement("button");
  minusBtn.type = "button";
  minusBtn.className = "tbv-batch-step";
  minusBtn.textContent = "−";

  const batchInput = document.createElement("input");
  batchInput.type = "number";
  batchInput.min = "1";
  batchInput.max = "16";
  batchInput.className = "tbv-batch-input";
  batchInput.value = String(state.batch_count);

  const plusBtn = document.createElement("button");
  plusBtn.type = "button";
  plusBtn.className = "tbv-batch-step";
  plusBtn.textContent = "+";

  const setBatchCount = (val) => {
    const clamped = Math.max(1, Math.min(16, Math.round(Number(val) || 1)));
    state.batch_count = clamped;
    batchInput.value = String(clamped);
    syncState(false);
  };
  minusBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setBatchCount(state.batch_count - 1);
  });
  plusBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setBatchCount(state.batch_count + 1);
  });
  batchInput.addEventListener("wheel", (e) => { if (document.activeElement === batchInput) e.preventDefault(); }, { passive: false });
  batchInput.addEventListener("change", () => setBatchCount(batchInput.value));
  batchInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      setBatchCount(batchInput.value);
      batchInput.blur();
    }
  });

  batchCtrl.appendChild(minusBtn);
  batchCtrl.appendChild(batchInput);
  batchCtrl.appendChild(plusBtn);
  batchCard.appendChild(batchLabel);
  batchCard.appendChild(batchCtrl);
  batchPop.appendChild(batchCard);
  startWrap.appendChild(batchPop);
  topControls.appendChild(startWrap);

  topbar.appendChild(topControls);
  studio.appendChild(topbar);

  // ===== MAIN TWO-COLUMN WORKSPACE =====
  const mainArea = document.createElement("div");
  mainArea.className = "tbv-main";
  const leftCol = document.createElement("div");
  leftCol.className = "tbv-left";
  const rightCol = document.createElement("div");
  rightCol.className = "tbv-right";
  mainArea.appendChild(leftCol);
  mainArea.appendChild(rightCol);
  studio.appendChild(mainArea);

  // ----- LEFT COLUMN: Reference Images Grid -----
  const imgGrid = document.createElement("div");
  imgGrid.className = "tbv-grid6";
  leftCol.appendChild(imgGrid);

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.style.display = "none";
  leftCol.appendChild(fileInput);

  let replaceTargetIndex = -1;

  const ingestFiles = async (files, targetIdx = -1) => {
    const valid = Array.from(files || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (valid.length === 0) return;

    if (targetIdx >= 0 && targetIdx < state.images.length) {
      try {
        const uploadedName = await uploadImageToComfy(valid[0]);
        state.images[targetIdx] = {
          name: uploadedName,
          enabled: state.images[targetIdx].enabled !== false,
        };
        syncState(false);
        renderAll();
      } catch (err) {
        console.error("[TURBULAB 视频工作台] Replace failed:", err);
      }
      fileInput.value = "";
      return;
    }

    for (const file of valid) {
      if (state.images.length >= 6) break;
      try {
        const uploadedName = await uploadImageToComfy(file);
        state.images.push({ name: uploadedName, enabled: true });
        syncState(false);
        renderAll();
      } catch (err) {
        console.error("[TURBULAB 视频工作台] Upload failed:", err);
      }
    }
    fileInput.value = "";
  };

  studio.addEventListener("paste", (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter((it) => it.type && it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (imgFiles.length > 0) {
      e.preventDefault();
      ingestFiles(imgFiles, -1);
    }
  });


  // Full-Card Drag & Drop (OS Files + ComfyUI Asset Library) + Red Full State + Per-Slot Replace
  const dropOverlay = document.createElement("div");
  dropOverlay.className = "tbv-drop-overlay";
  dropOverlay.innerHTML = `
    <div class="tbv-drop-icon">
      <svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
    </div>
    <div class="tbv-drop-title">松开上传图片</div>
    <div class="tbv-drop-sub">支持本地图片或从左侧资产库直接拖入任意位置（最多 6 张）</div>
  `;
  const dropTitleEl = dropOverlay.querySelector(".tbv-drop-title");
  const dropSubEl = dropOverlay.querySelector(".tbv-drop-sub");
  studio.appendChild(dropOverlay);

  const ingestDataTransfer = async (dt, targetIdx = -1) => {
    if (!dt) return false;
    const osFiles = Array.from(dt.files || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (osFiles.length > 0) {
      await ingestFiles(osFiles, targetIdx);
      showToast(targetIdx >= 0 ? `已替换图${targetIdx + 1}` : `已上传 ${osFiles.length} 张参考图`);
      return true;
    }
    const urls = extractImageUrlsFromDataTransfer(dt);
    if (urls.length > 0) {
      const fetched = [];
      for (const u of urls) {
        if (targetIdx >= 0 && fetched.length >= 1) break;
        if (targetIdx < 0 && state.images.length + fetched.length >= 6) break;
        try {
          fetched.push(await fetchUrlAsImageFile(u));
        } catch (err) {
          console.warn("[TURBULAB] Asset fetch failed:", u, err);
        }
      }
      if (fetched.length > 0) {
        await ingestFiles(fetched, targetIdx);
        showToast(targetIdx >= 0 ? `已替换图${targetIdx + 1}` : `已从资产库导入 ${fetched.length} 张参考图`);
        return true;
      }
    }
    return false;
  };

  let activeReplaceSlot = null;
  const clearReplaceHighlight = () => {
    if (activeReplaceSlot) {
      activeReplaceSlot.classList.remove("replace-over");
      activeReplaceSlot = null;
    }
  };

  const syncDropOverlayState = () => {
    const isFull = state.images.length >= 6;
    dropOverlay.classList.toggle("is-full", isFull);
    if (isFull) {
      dropTitleEl.textContent = "参考图已满 (6/6)";
      dropSubEl.textContent = "拖到已有图片上可直接替换，或先移除旧图";
    } else {
      dropTitleEl.textContent = "松开上传图片";
      dropSubEl.textContent = `当前 ${state.images.length}/6 张 · 拖入空白处继续添加，拖到已有图上直接替换`;
    }
  };

  let cardDragDepth = 0;
  const handleDragHover = (e) => {
    const slotEl = e.target?.closest?.(".tbv-slot.has-img");
    if (slotEl) {
      if (activeReplaceSlot !== slotEl) {
        clearReplaceHighlight();
        activeReplaceSlot = slotEl;
        slotEl.classList.add("replace-over");
      }
      dropOverlay.classList.remove("active");
    } else {
      clearReplaceHighlight();
      syncDropOverlayState();
      dropOverlay.classList.add("active");
    }
  };

  studio.addEventListener("dragenter", (e) => {
    if (!isLikelyImageDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    cardDragDepth++;
    handleDragHover(e);
  });
  studio.addEventListener("dragover", (e) => {
    if (!isLikelyImageDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    handleDragHover(e);
  });
  studio.addEventListener("dragleave", (e) => {
    if (cardDragDepth <= 0) return;
    e.stopPropagation();
    cardDragDepth--;
    if (cardDragDepth <= 0) {
      cardDragDepth = 0;
      clearReplaceHighlight();
      dropOverlay.classList.remove("active");
    }
  });
  studio.addEventListener("drop", async (e) => {
    if (!isLikelyImageDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const slotEl = e.target?.closest?.(".tbv-slot.has-img");
    const targetIdx = slotEl ? Number(slotEl.dataset.slotIdx) : -1;
    cardDragDepth = 0;
    clearReplaceHighlight();
    dropOverlay.classList.remove("active");

    if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < state.images.length) {
      await ingestDataTransfer(e.dataTransfer, targetIdx);
      return;
    }
    if (state.images.length >= 6) {
      showToast("参考图已满 (6/6)，可拖到已有图片上直接替换");
      return;
    }
    await ingestDataTransfer(e.dataTransfer, -1);
  });

  fileInput.addEventListener("change", () => {
    const idx = replaceTargetIndex;
    replaceTargetIndex = -1;
    ingestFiles(fileInput.files, idx);
  });

  // ----- LEFT COLUMN: Enlarged Scrollable Prompt -----
  const promptSec = document.createElement("div");
  promptSec.className = "tbv-prompt-section";
  const promptHead = document.createElement("div");
  promptHead.className = "tbv-section-head";
  const promptLbl = document.createElement("span");
  promptLbl.className = "tbv-label";
  promptLbl.textContent = "视频提示词";
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "tbv-clear-btn";
  clearBtn.textContent = "清空";
  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    promptArea.focus();
    promptArea.select();
    let undoneOk = false;
    try { undoneOk = document.execCommand("delete"); } catch (_) {}
    if (!undoneOk) promptArea.value = "";
    state.prompt = "";
    showToast("已清空提示词（Ctrl+Z 可撤销）");
    syncState(false);
  });
  promptHead.appendChild(promptLbl);
  promptHead.appendChild(clearBtn);

  const promptArea = document.createElement("textarea");
  promptArea.className = "tbv-textarea";
  promptArea.placeholder = "描述镜头运动、光影变化、材质细节与画面节奏...";
  promptArea.value = state.prompt;
  promptArea.addEventListener("input", () => {
    state.prompt = promptArea.value;
    syncState(false);
  });
  promptArea.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      syncState(true);
      triggerComfyRun(state.batch_count);
      showToast(state.batch_count > 1 ? `已提交 ${state.batch_count} 次生成任务` : "已启动生成任务");
      return;
    }
    e.stopPropagation();
  });

  promptSec.appendChild(promptHead);
  promptSec.appendChild(promptArea);
  leftCol.appendChild(promptSec);

  // ----- LEFT COLUMN: Video Duration (Free Seconds: 1-20s + 3-15s Dial + Quick Pills) -----
  const secCard = document.createElement("div");
  secCard.className = "tbv-card";
  const secHead = document.createElement("div");
  secHead.className = "tbv-section-head";
  const secLbl = document.createElement("span");
  secLbl.className = "tbv-label";
  secLbl.textContent = "视频时长";

  const secHeadRight = document.createElement("div");
  secHeadRight.className = "tbv-sec-head-right";

  const secMiniPills = document.createElement("div");
  secMiniPills.className = "tbv-sec-mini-pills";
  const SEC_PRESETS = [
    { s: 5, label: "5s" },
    { s: 8, label: "8s" },
    { s: 10, label: "10s" },
    { s: 15, label: "15s" },
  ];
  const secPillBtns = new Map();
  for (const p of SEC_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tbv-sec-mini-btn";
    b.textContent = p.label;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      state.seconds = p.s;
      renderControls();
      syncState(false);
    });
    secMiniPills.appendChild(b);
    secPillBtns.set(p.s, b);
  }

  const secInput = document.createElement("input");
  secInput.type = "number";
  secInput.min = "1";
  secInput.max = "20";
  secInput.step = "0.5";
  secInput.className = "tbv-sec-input";
  secInput.title = "可直接输入 1–20 之间的自由秒数";
  const secUnit = document.createElement("span");
  secUnit.className = "tbv-sec-unit";
  secUnit.textContent = "秒";
  secHeadRight.appendChild(secMiniPills);
  secHeadRight.appendChild(secInput);
  secHeadRight.appendChild(secUnit);
  secHead.appendChild(secLbl);
  secHead.appendChild(secHeadRight);
  secCard.appendChild(secHead);

  const secRuler = document.createElement("div");
  secRuler.className = "tbv-ruler-wrap";
  const secTicksWrap = document.createElement("div");
  secTicksWrap.className = "tbv-ruler-ticks";
  const SEC_TICKS = 25;
  const secTickEls = [];
  for (let i = 0; i < SEC_TICKS; i++) {
    const t = document.createElement("span");
    t.className = "tbv-ruler-tick" + (i % 4 === 0 ? " major" : "");
    secTicksWrap.appendChild(t);
    secTickEls.push(t);
  }
  const secDot = document.createElement("span");
  secDot.className = "tbv-ruler-dot";
  const secNeedle = document.createElement("span");
  secNeedle.className = "tbv-ruler-needle";
  secRuler.appendChild(secTicksWrap);
  secRuler.appendChild(secDot);
  secRuler.appendChild(secNeedle);
  secCard.appendChild(secRuler);

  secInput.addEventListener("wheel", (e) => { if (document.activeElement === secInput) e.preventDefault(); }, { passive: false });
  secInput.addEventListener("change", () => {
    state.seconds = clampSec(secInput.value);
    renderControls();
    syncState(false);
  });
  secInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      state.seconds = clampSec(secInput.value);
      renderControls();
      syncState(false);
      secInput.blur();
    }
  });

  const updateSecFromClientX = (clientX) => {
    const rect = secRuler.getBoundingClientRect();
    const pad = 14;
    const usable = Math.max(1, rect.width - pad * 2);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - pad) / usable));
    state.seconds = clampSec(Math.round(3 + ratio * 12));
    renderControls();
    syncState(false);
  };
  let draggingSec = false;
  secRuler.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    draggingSec = true;
    try { secRuler.setPointerCapture(e.pointerId); } catch (_) {}
    updateSecFromClientX(e.clientX);
  });
  secRuler.addEventListener("pointermove", (e) => {
    if (!draggingSec) return;
    updateSecFromClientX(e.clientX);
  });
  const endSecDrag = (e) => {
    if (!draggingSec) return;
    draggingSec = false;
    try { secRuler.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  secRuler.addEventListener("pointerup", endSecDrag);
  secRuler.addEventListener("pointercancel", endSecDrag);
  secRuler.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    state.seconds = 5;
    renderControls();
    syncState(false);
    showToast("已重置为默认 5 秒");
  });

  // ----- Unified Parameter Dock: Duration + Aspect Ratio + Quality (compact to maximize prompt area) -----
  const div1 = document.createElement("div");
  div1.className = "tbv-param-divider";
  secCard.appendChild(div1);

  const ratioHead = document.createElement("div");
  ratioHead.className = "tbv-section-head";
  const ratioLbl = document.createElement("span");
  ratioLbl.className = "tbv-label";
  ratioLbl.textContent = "画面比例";
  const ratioDimHint = document.createElement("span");
  ratioDimHint.className = "tbv-sub-hint";
  ratioHead.appendChild(ratioLbl);
  ratioHead.appendChild(ratioDimHint);
  secCard.appendChild(ratioHead);

  const ratioBar = document.createElement("div");
  ratioBar.className = "tbv-seg-bar";
  const ratioBtns = new Map();
  for (const r of RATIOS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tbv-seg-item";
    btn.innerHTML = `${r.icon}<span>${r.key}</span>`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.ratio = r.key;
      renderControls();
      syncState(true);
    });
    ratioBar.appendChild(btn);
    ratioBtns.set(r.key, btn);
  }
  secCard.appendChild(ratioBar);

  const div2 = document.createElement("div");
  div2.className = "tbv-param-divider";
  secCard.appendChild(div2);

  const qualHead = document.createElement("div");
  qualHead.className = "tbv-section-head";
  const qualLbl = document.createElement("span");
  qualLbl.className = "tbv-label";
  qualLbl.textContent = "输出像素";
  const qualHint = document.createElement("span");
  qualHint.className = "tbv-sub-hint";
  qualHint.textContent = "32倍对齐";
  qualHead.appendChild(qualLbl);
  qualHead.appendChild(qualHint);
  secCard.appendChild(qualHead);

  const qualBar = document.createElement("div");
  qualBar.className = "tbv-seg-bar";
  const qualBtns = new Map();
  for (const q of QUALITIES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tbv-seg-item";
    btn.innerHTML = `<span>${q.title}</span>`;
    btn.title = `${q.title} · ${q.tag}`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.quality = q.key;
      renderControls();
      syncState(true);
    });
    qualBar.appendChild(btn);
    qualBtns.set(q.key, btn);
  }
  secCard.appendChild(qualBar);
  leftCol.appendChild(secCard);

  // ===== RIGHT COLUMN: Video Stage & Actions =====
  const rightHead = document.createElement("div");
  rightHead.className = "tbv-right-head";
  const rightLbl = document.createElement("span");
  rightLbl.className = "tbv-label";
  rightLbl.textContent = "成片预览";
  const specPill = document.createElement("span");
  specPill.className = "tbv-spec-pill";
  rightHead.appendChild(rightLbl);
  rightHead.appendChild(specPill);
  rightCol.appendChild(rightHead);

  const stage = document.createElement("div");
  stage.className = "tbv-stage";
  rightCol.appendChild(stage);

  const downloadVideo = () => {
    const url = buildViewUrl(state.last_video);
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = state.last_video.filename || "turbulab_video.mp4";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Right-click context menu on video/GIF preview (bypasses ComfyUI node menu)
  const handleStageContextMenu = (e) => {
    const vidUrl = buildViewUrl(state.last_video);
    if (!vidUrl) return;
    e.preventDefault();
    e.stopPropagation();
    const absUrl = new URL(vidUrl, window.location.origin).href;
    showVideoContextMenu(e.clientX, e.clientY, state.theme, [
      {
        label: "复制当前帧成图",
        kbd: "PNG",
        action: async () => {
          try {
            await copyVideoFrameToClipboard(currentMediaEl);
            showToast("已复制当前帧到剪贴板");
          } catch (err) {
            console.error("[TURBULAB 视频工作台] Copy frame failed:", err);
            showToast("复制当前帧失败");
          }
        },
      },
      {
        label: "复制成片链接",
        kbd: "URL",
        action: async () => {
          try {
            await copyTextToClipboard(absUrl);
            showToast("已复制成片链接");
          } catch (_) {
            showToast("复制链接失败");
          }
        },
      },
      {
        label: "下载成片",
        action: () => downloadVideo(),
      },
      {
        label: "新标签页打开",
        action: () => window.open(vidUrl, "_blank", "noopener"),
      },
    ]);
  };
  stage.addEventListener("contextmenu", handleStageContextMenu);
  stage.addEventListener("mousedown", (e) => {
    if (e.button === 2) e.stopPropagation();
  });

  const resultBar = document.createElement("div");
  resultBar.className = "tbv-result-bar";
  const fileInfo = document.createElement("div");
  fileInfo.className = "tbv-file-info";
  fileInfo.textContent = "尚未生成视频 · 右键成片可复制或下载";

  const resultActions = document.createElement("div");
  resultActions.className = "tbv-result-actions";

  const copyFrameBtn = document.createElement("button");
  copyFrameBtn.type = "button";
  copyFrameBtn.className = "tbv-action-btn";
  copyFrameBtn.textContent = "复制当前帧";
  copyFrameBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    try {
      await copyVideoFrameToClipboard(currentMediaEl);
      showToast("已复制当前帧到剪贴板");
    } catch (_) {
      showToast("复制当前帧失败");
    }
  });

  const dlBtn = document.createElement("button");
  dlBtn.type = "button";
  dlBtn.className = "tbv-action-btn primary";
  dlBtn.textContent = "下载成片";
  dlBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    downloadVideo();
  });

  resultActions.appendChild(copyFrameBtn);
  resultActions.appendChild(dlBtn);
  resultBar.appendChild(fileInfo);
  resultBar.appendChild(resultActions);
  rightCol.appendChild(resultBar);

  // ===== BOTTOM SEGMENTED PROGRESS BAR (Ref Image 4) =====
  const progDock = document.createElement("div");
  progDock.className = "tbv-prog-dock";
  const progHead = document.createElement("div");
  progHead.className = "tbv-prog-head";
  const progLeft = document.createElement("div");
  progLeft.className = "tbv-prog-left";
  const progPct = document.createElement("span");
  progPct.className = "tbv-prog-pct";
  progPct.textContent = "0%";
  const progPill = document.createElement("span");
  progPill.className = "tbv-prog-pill";
  progPill.innerHTML = `<span class="tbv-prog-pill-dot"></span><span class="tbv-prog-pill-txt">IDLE</span>`;
  const progPillTxt = progPill.querySelector(".tbv-prog-pill-txt");
  const progStatus = document.createElement("span");
  progStatus.className = "tbv-prog-status";
  progStatus.textContent = "就绪";
  progLeft.appendChild(progPct);
  progLeft.appendChild(progPill);
  progLeft.appendChild(progStatus);

  const progHint = document.createElement("span");
  progHint.className = "tbv-prog-hint";
  progHint.textContent = "右键成片可复制当前帧或链接";

  progHead.appendChild(progLeft);
  progHead.appendChild(progHint);

  const progBars = document.createElement("div");
  progBars.className = "tbv-prog-bars";
  const segEls = [];
  for (let i = 0; i < PROGRESS_SEGMENTS; i++) {
    const seg = document.createElement("span");
    seg.className = "tbv-prog-seg";
    progBars.appendChild(seg);
    segEls.push(seg);
  }
  progDock.appendChild(progHead);
  progDock.appendChild(progBars);
  studio.appendChild(progDock);

  const applyProgress = (p) => {
    const pct = Math.max(0, Math.min(100, Math.round(Number(p.percent) || 0)));
    progPct.textContent = `${pct}%`;
    progPillTxt.textContent = p.running ? (p.max > 0 ? `${p.value}/${p.max}` : "RUN") : (pct === 100 ? "DONE" : "IDLE");
    progStatus.textContent = p.label || (p.running ? "生成中" : "就绪");
    startBtn.classList.toggle("running", !!p.running);
    const litCount = Math.round((pct / 100) * PROGRESS_SEGMENTS);
    for (let i = 0; i < PROGRESS_SEGMENTS; i++) {
      segEls[i].classList.toggle("filled", i < litCount);
    }
  };
  applyProgress(sharedVideoProgress);

  // ===== RENDER FUNCTIONS =====
  const renderImages = () => {
    imgGrid.innerHTML = "";
    imgGrid.classList.toggle("compact", state.images.length >= 3);

    state.images.forEach((item, idx) => {
      const slot = document.createElement("div");
      slot.className = "tbv-slot has-img" + (item.enabled === false ? " disabled" : "");
      slot.dataset.slotIdx = String(idx);
      const replaceMask = document.createElement("div");
      replaceMask.className = "tbv-slot-replace-mask";
      replaceMask.textContent = `松开替换图${idx + 1}`;

      const img = document.createElement("img");
      img.src = buildInputImgUrl(item.name);
      img.title = "点击替换参考图";
      img.addEventListener("click", (e) => {
        e.stopPropagation();
        replaceTargetIndex = idx;
        fileInput.multiple = false;
        fileInput.click();
      });

      const badge = document.createElement("span");
      badge.className = "tbv-slot-badge";
      badge.textContent = `图${idx + 1}`;

      const tools = document.createElement("div");
      tools.className = "tbv-slot-tools";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "tbv-icon-btn" + (item.enabled === false ? " off" : "");
      toggleBtn.title = item.enabled === false ? "启用此参考图" : "暂时禁用此参考图";
      toggleBtn.textContent = item.enabled === false ? "○" : "●";
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.images[idx].enabled = item.enabled === false;
        syncState(false);
        renderAll();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "tbv-icon-btn";
      delBtn.title = "移除图片";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.images.splice(idx, 1);
        syncState(false);
        renderAll();
      });

      tools.appendChild(toggleBtn);
      tools.appendChild(delBtn);
      slot.appendChild(img);
      slot.appendChild(badge);
      slot.appendChild(tools);
      slot.appendChild(replaceMask);
      imgGrid.appendChild(slot);
    });

    if (state.images.length < 6) {
      const addSlot = document.createElement("div");
      addSlot.className = "tbv-slot tbv-add-slot";
      addSlot.innerHTML = `<span class="tbv-add-plus">+</span><span>添加参考图</span>`;
      addSlot.addEventListener("click", (e) => {
        e.stopPropagation();
        replaceTargetIndex = -1;
        fileInput.multiple = true;
        fileInput.click();
      });
      addSlot.addEventListener("dragover", (e) => {
        e.preventDefault();
        addSlot.classList.add("dragover");
      });
      addSlot.addEventListener("dragleave", () => addSlot.classList.remove("dragover"));
      addSlot.addEventListener("drop", (e) => {
        e.preventDefault();
        addSlot.classList.remove("dragover");
        ingestFiles(e.dataTransfer?.files, -1);
      });
      imgGrid.appendChild(addSlot);
    }
  };

  const renderFileInfoText = () => {
    if (!state.last_video?.filename) {
      fileInfo.textContent = "尚未生成视频 · 右键成片可复制或下载";
      return;
    }
    const dimTag = decodedDims ? ` · 实测 ${decodedDims[0]}×${decodedDims[1]}` : "";
    fileInfo.textContent = `已保存: ${state.last_video.filename}${dimTag}`;
  };

  const renderControls = () => {
    const sec = clampSec(state.seconds);
    if (document.activeElement !== secInput) {
      secInput.value = Number.isInteger(sec) ? String(sec) : sec.toFixed(1);
    }
    const secRatio = Math.max(0, Math.min(1, (sec - 3) / 12));
    secDot.style.left = `calc(14px + (100% - 28px) * ${secRatio})`;
    secNeedle.style.left = `calc(14px + (100% - 28px) * ${secRatio})`;
    const activeTick = Math.round(secRatio * (SEC_TICKS - 1));
    secTickEls.forEach((el, idx) => el.classList.toggle("near", Math.abs(idx - activeTick) <= 1));
    for (const [sVal, btn] of secPillBtns.entries()) {
      btn.classList.toggle("active", Math.abs(sec - sVal) < 0.05);
    }

    for (const [key, btn] of ratioBtns.entries()) {
      btn.classList.toggle("active", key === state.ratio);
    }
    for (const [key, btn] of qualBtns.entries()) {
      btn.classList.toggle("active", key === state.quality);
    }
    const [w, h] = computeWH(state.ratio, state.quality);
    ratioDimHint.textContent = `${w} × ${h}`;
    specPill.textContent = `${sec}s · ${state.ratio} · ${state.quality.toUpperCase()} (${w}×${h})`;
  };

  const renderVideo = () => {
    const vidUrl = buildViewUrl(state.last_video);
    copyFrameBtn.disabled = !vidUrl;
    dlBtn.disabled = !vidUrl;
    renderFileInfoText();

    if (!vidUrl) {
      currentMediaEl = null;
      stage.innerHTML = `
        <div class="tbv-empty-stage">
          <svg viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="3"/><polygon points="10 9 15.5 12 10 15 10 9"/></svg>
          <div>上传参考图并输入提示词后，点击右上角 START 运行</div>
        </div>
      `;
      return;
    }

    const isGif = /\.gif$/i.test(state.last_video.filename || "");
    stage.innerHTML = "";
    decodedDims = null;

    if (isGif) {
      const img = document.createElement("img");
      img.className = "tbv-gif";
      img.src = vidUrl;
      img.crossOrigin = "anonymous";
      img.addEventListener("load", () => {
        if (img.naturalWidth && img.naturalHeight) {
          decodedDims = [img.naturalWidth, img.naturalHeight];
          renderFileInfoText();
        }
      });
      img.addEventListener("contextmenu", handleStageContextMenu);
      currentMediaEl = img;
      stage.appendChild(img);
    } else {
      const video = document.createElement("video");
      video.className = "tbv-video";
      video.src = vidUrl;
      video.controls = true;
      video.loop = true;
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = "anonymous";
      video.addEventListener("loadedmetadata", () => {
        if (video.videoWidth && video.videoHeight) {
          decodedDims = [video.videoWidth, video.videoHeight];
          renderFileInfoText();
        }
      });
      video.addEventListener("contextmenu", handleStageContextMenu);
      currentMediaEl = video;
      stage.appendChild(video);
    }
  };

  const renderAll = () => {
    syncThemeUI();
    promptArea.value = state.prompt;
    batchInput.value = String(state.batch_count);
    renderImages();
    renderControls();
    renderVideo();
  };

  renderAll();
  syncState(true);

  const onVideoResult = (stamped) => {
    state.last_video = stamped;
    syncState(false);
    renderVideo();
  };
  const onGlobalTheme = (ev) => {
    const next = ev?.detail?.theme;
    if ((next === "dark" || next === "light") && state.theme !== next) {
      state.theme = next;
      syncThemeUI();
      syncState(false);
    }
  };

  activeVideoUpdaters.add(onVideoResult);
  activeVideoProgressListeners.add(applyProgress);
  window.addEventListener(THEME_EVENT_NAME, onGlobalTheme);

  const domWidget = node.addDOMWidget("turbulab_video_workbench_ui", "custom", studio, {
    serialize: false,
    hideOnZoom: false,
  });
  domWidget.computeSize = () => [960, 760];

  node.size = [1004, 802];
  node.resizable = false;

  const origOnConfigure = node.onConfigure;
  node.onConfigure = function (...args) {
    origOnConfigure?.apply(this, args);
    loadFromWidget();
    renderAll();
    syncState(true);
  };

  const origOnRemoved = node.onRemoved;
  node.onRemoved = function (...args) {
    activeVideoUpdaters.delete(onVideoResult);
    activeVideoProgressListeners.delete(applyProgress);
    window.removeEventListener(THEME_EVENT_NAME, onGlobalTheme);
    if (this.id != null) mountedVideoNodes.delete(String(this.id));
    origOnRemoved?.apply(this, args);
  };
}

app.registerExtension({
  name: "Turbulab.VideoWorkbench.UI",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "TurbulabVideoWorkbench") return;
    const origCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function (...args) {
      origCreated?.apply(this, args);
      mountVideoWorkbenchUI(this);
    };
  },
});
