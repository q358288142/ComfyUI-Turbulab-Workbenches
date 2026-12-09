/**
 * TURBULAB 图像编辑工作台 (v4.0) — Carbon+Lime / Alabaster Dual-Theme Studio
 * Path: web/turbulab_workbench.js
 *
 * Updates in v4.0:
 *   - Removed right-side floating rail; unified single-card studio architecture
 *   - Bi-directional ComfyUI theme linkage (Obsidian Dark <-> Light) with [☾ DARK | ☀ LIGHT] capsule switcher
 *   - Pure carbon black + acid neon-lime (#B8FF2C) dark palette & architectural alabaster light palette
 *   - Tactile hardware tick-ruler fidelity slider, segmented matte pill buttons & precision scrollbar
 *   - Double-bezel "START" pill button with hover-reveal single-run batch count drawer (1–16)
 *   - Full-width bottom segmented vertical-bar progress indicator wired to ComfyUI live progress events
 *   - Right-click context menu on output preview to copy PNG image directly to clipboard (bypassing ComfyUI node menu)
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const STYLE_ID = "turbulab-workbench-styles-v45";
const THEME_STORAGE_KEY = "turbulab_workbench_theme";
const THEME_EVENT_NAME = "turbulab:theme-change";
const DISPLAY_TITLE = "TURBULAB 图像编辑工作台";
const LEGACY_TITLES = new Set(["TURBULAB 创作工作台", "TurbulabWorkbench", ""]);

const RES_TIERS = [
  { key: "1K", title: "1K", tag: "" },
  { key: "2K", title: "2K", tag: "推荐" },
  { key: "4K", title: "4K", tag: "高显存" },
];

const PROGRESS_SEGMENTS = 60;

const activeWorkbenchUpdaters = new Set();
const activeProgressListeners = new Set();
const mountedImageNodes = new Map();
let wsListenerRegistered = false;
let imagePromptHookInstalled = false;
let comfyThemeWatcherInstalled = false;
let suppressComfyThemeSyncUntil = 0;

let sharedProgress = {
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
  suppressComfyThemeSyncUntil = Date.now() + 900;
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
  if (comfyThemeWatcherInstalled) return;
  comfyThemeWatcherInstalled = true;
  let lastPalette = readComfyPaletteId();
  setInterval(() => {
    if (Date.now() < suppressComfyThemeSyncUntil) return;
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

function emitProgress(patch) {
  sharedProgress = { ...sharedProgress, ...patch };
  for (const fn of activeProgressListeners) {
    try {
      fn(sharedProgress);
    } catch (_) {}
  }
}

function registerResultListener() {
  if (wsListenerRegistered) return;
  wsListenerRegistered = true;
  api.addEventListener("turbulab.workbench.result", (ev) => {
    const info = ev?.detail;
    if (!info || !info.filename) return;
    const stamped = { ...info, _ts: Date.now() };
    for (const fn of activeWorkbenchUpdaters) {
      try {
        fn(stamped);
      } catch (_) {}
    }
  });
  api.addEventListener("execution_start", () => {
    emitProgress({ running: true, percent: 4, value: 0, max: 0, label: "启动中" });
  });
  api.addEventListener("progress", (ev) => {
    const d = ev?.detail || {};
    const val = Number(d.value) || 0;
    const max = Number(d.max) || 0;
    const pct = max > 0 ? Math.max(2, Math.min(99, Math.round((val / max) * 100))) : 50;
    emitProgress({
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
      emitProgress({ running: false, percent: 100, label: "已完成" });
    } else if (!sharedProgress.running) {
      emitProgress({ running: true, percent: Math.max(sharedProgress.percent, 8), label: "执行中" });
    }
  });
  api.addEventListener("execution_success", () => {
    emitProgress({ running: false, percent: 100, label: "已完成" });
  });
  api.addEventListener("execution_error", () => {
    emitProgress({ running: false, percent: 0, label: "执行出错" });
  });
  api.addEventListener("execution_interrupted", () => {
    emitProgress({ running: false, percent: 0, label: "已中断" });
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
    console.warn("[TURBULAB 图像编辑工作台] app.queuePrompt failed, trying button fallback:", err);
  }
  const btn = document.querySelector('[data-testid="queue-button"], .comfyui-queue-button, #queue-button');
  if (btn) {
    for (let i = 0; i < count; i++) btn.click();
    return true;
  }
  return false;
}

function installImagePromptStateSync() {
  if (imagePromptHookInstalled || !api || typeof api.queuePrompt !== "function") return;
  imagePromptHookInstalled = true;
  const origQueuePrompt = api.queuePrompt;
  api.queuePrompt = async function (number, promptData, ...rest) {
    try {
      const output = promptData?.output;
      if (output && typeof output === "object") {
        for (const [nodeId, entry] of Object.entries(output)) {
          if (entry?.class_type === "TurbulabWorkbench" && entry.inputs) {
            const liveGetter = mountedImageNodes.get(String(nodeId));
            if (typeof liveGetter === "function") {
              entry.inputs.state_json = liveGetter();
            }
          }
        }
      }
    } catch (err) {
      console.warn("[TURBULAB 图像编辑工作台] Prompt sync warning:", err);
    }
    return origQueuePrompt.call(this, number, promptData, ...rest);
  };
}

async function copyImageUrlToClipboard(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const blob = await resp.blob();
  let pngBlob = blob;
  if (blob.type !== "image/png") {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    pngBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))), "image/png");
    });
    bmp.close?.();
  }
  if (navigator.clipboard && window.ClipboardItem) {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
    return true;
  }
  throw new Error("Clipboard image API unavailable");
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
    .tb-studio, .tb-studio * {
      box-sizing: border-box;
      font-family: "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }

    /* ==============================================================
       DARK THEME — Pure Matte Carbon + Acid Neon Lime (#B8FF2C)
       ============================================================== */
    .tb-studio {
      --tb-bg: linear-gradient(180deg, #0c0c0d 0%, #070708 100%);
      --tb-card-border: #202022;
      --tb-card-shadow: 0 22px 54px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      --tb-surface: #131315;
      --tb-surface-border: #222225;
      --tb-surface-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03);
      --tb-well: #0b0b0c;
      --tb-well-border: #1e1e21;
      --tb-well-focus-border: rgba(184, 255, 44, 0.55);
      --tb-well-focus-ring: 0 0 0 3px rgba(184, 255, 44, 0.12);
      --tb-divider: #242427;

      --tb-text: #f3f3f4;
      --tb-text-sub: #8b8b90;
      --tb-text-muted: #5a5a5f;

      --tb-accent: #b5f22a;
      --tb-accent-soft: rgba(181, 242, 42, 0.11);
      --tb-accent-border: rgba(181, 242, 42, 0.38);
      --tb-accent-ink: #09090a;
      --tb-accent-glow: 0 0 10px rgba(181, 242, 42, 0.28);

      --tb-seg-bg: #141416;
      --tb-seg-border: #232326;
      --tb-seg-active-bg: #202024;
      --tb-seg-active-border: rgba(255, 255, 255, 0.16);
      --tb-seg-active-text: #f5f5f7;

      --tb-tick-minor: rgba(255, 255, 255, 0.14);
      --tb-tick-major: rgba(255, 255, 255, 0.34);
      --tb-thumb-bg: #d4d4d8;
      --tb-thumb-border: #0a0a0b;

      --tb-scroll-track: #101012;
      --tb-scroll-thumb: #2f2f34;
      --tb-scroll-thumb-hover: #b8ff2c;

      --tb-stage-bg: #080809;
      --tb-stage-border: #1e1e21;
      --tb-slot-bg: #111113;
      --tb-slot-border: #242428;
      --tb-slot-hover: #3a3a40;

      --tb-theme-track: #141416;
      --tb-theme-border: #26262a;
      --tb-theme-active-bg: #f2f3f5;
      --tb-theme-active-text: #09090a;
      --tb-theme-inactive-text: #7e7e84;

      --tb-start-outer: #111113;
      --tb-start-outer-border: #2a2a2e;
      --tb-start-inner-border: rgba(255, 255, 255, 0.12);
      --tb-start-text: #e8e8ec;
      --tb-start-hover-border: rgba(184, 255, 44, 0.65);
      --tb-start-hover-text: #b8ff2c;
      --tb-start-shadow: 0 8px 22px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.06);

      --tb-pop-bg: #121214;
      --tb-pop-border: #2a2a2f;
      --tb-pop-shadow: 0 14px 32px rgba(0, 0, 0, 0.72);

      --tb-prog-off: #26272a;
      --tb-prog-on: #f1f2f4;
      --tb-prog-on-shadow: none;

      --tb-btn-bg: #18181b;
      --tb-btn-border: #2a2a2f;
      --tb-btn-text: #dcdce0;
      --tb-btn-hover: #222227;
      --tb-btn-pri-bg: #f2f3f5;
      --tb-btn-pri-text: #09090a;
      --tb-btn-pri-hover: #ffffff;

      width: 960px;
      height: 720px;
      background: var(--tb-bg);
      color: var(--tb-text);
      border-radius: 20px;
      border: 1px solid var(--tb-card-border);
      box-shadow: var(--tb-card-shadow);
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
    .tb-studio[data-theme="light"] {
      --tb-bg: linear-gradient(180deg, #f5f6f8 0%, #edeff2 100%);
      --tb-card-border: #d5d8de;
      --tb-card-shadow: 0 18px 44px rgba(18, 22, 30, 0.11), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      --tb-surface: #ffffff;
      --tb-surface-border: #dcdfe5;
      --tb-surface-shadow: 0 1px 2px rgba(18, 22, 30, 0.03);
      --tb-well: #f8f9fa;
      --tb-well-border: #d8dbe2;
      --tb-well-focus-border: #16171a;
      --tb-well-focus-ring: 0 0 0 3px rgba(22, 23, 26, 0.08);
      --tb-divider: #e0e3e9;

      --tb-text: #16171a;
      --tb-text-sub: #656871;
      --tb-text-muted: #9397a1;

      --tb-accent: #16171a;
      --tb-accent-soft: rgba(22, 23, 26, 0.08);
      --tb-accent-border: #16171a;
      --tb-accent-ink: #ffffff;
      --tb-accent-glow: 0 2px 8px rgba(22, 23, 26, 0.16);

      --tb-seg-bg: #e7e9ee;
      --tb-seg-border: #d7dae1;
      --tb-seg-active-bg: #ffffff;
      --tb-seg-active-border: #16171a;
      --tb-seg-active-text: #16171a;

      --tb-tick-minor: rgba(22, 23, 26, 0.16);
      --tb-tick-major: rgba(22, 23, 26, 0.42);
      --tb-thumb-bg: #16171a;
      --tb-thumb-border: #ffffff;

      --tb-scroll-track: #eceef2;
      --tb-scroll-thumb: #c0c4cd;
      --tb-scroll-thumb-hover: #16171a;

      --tb-stage-bg: #e6e8ec;
      --tb-stage-border: #d5d8df;
      --tb-slot-bg: #f7f8fa;
      --tb-slot-border: #d5d8df;
      --tb-slot-hover: #8a8f9a;

      --tb-theme-track: #e6e8ec;
      --tb-theme-border: #d2d5dc;
      --tb-theme-active-bg: #16171a;
      --tb-theme-active-text: #ffffff;
      --tb-theme-inactive-text: #656871;

      --tb-start-outer: #16171a;
      --tb-start-outer-border: #16171a;
      --tb-start-inner-border: rgba(255, 255, 255, 0.22);
      --tb-start-text: #f5f5f7;
      --tb-start-hover-border: #000000;
      --tb-start-hover-text: #ffffff;
      --tb-start-shadow: 0 6px 16px rgba(18, 22, 30, 0.18);

      --tb-pop-bg: #ffffff;
      --tb-pop-border: #d4d7de;
      --tb-pop-shadow: 0 12px 28px rgba(18, 22, 30, 0.16);

      --tb-prog-off: #d6d9e0;
      --tb-prog-on: #16171a;
      --tb-prog-on-shadow: none;

      --tb-btn-bg: #ffffff;
      --tb-btn-border: #d4d7de;
      --tb-btn-text: #16171a;
      --tb-btn-hover: #eff1f4;
      --tb-btn-pri-bg: #16171a;
      --tb-btn-pri-text: #ffffff;
      --tb-btn-pri-hover: #2b2d33;
    }

    /* ==============================================================
       TOP STUDIO HEADER BAR
       ============================================================== */
    .tb-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--tb-divider);
      flex-shrink: 0;
      gap: 12px;
      position: relative;
      z-index: 30;
    }
    .tb-brand {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .tb-brand-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--tb-accent);
      box-shadow: var(--tb-accent-glow);
      flex-shrink: 0;
    }
    .tb-brand-title {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: var(--tb-text);
      text-transform: uppercase;
    }
    .tb-brand-sub {
      font-size: 10.5px;
      font-weight: 500;
      letter-spacing: 0.06em;
      color: var(--tb-text-sub);
      padding-left: 8px;
      border-left: 1px solid var(--tb-divider);
    }

    .tb-topbar-controls {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    /* Theme Switcher Capsule (Ref Image 5: [☾ DARK | ☀ LIGHT]) */
    .tb-theme-switch {
      display: inline-flex;
      align-items: center;
      padding: 3px;
      border-radius: 999px;
      background: var(--tb-theme-track);
      border: 1px solid var(--tb-theme-border);
      gap: 2px;
      height: 34px;
    }
    .tb-theme-opt {
      height: 26px;
      padding: 0 11px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--tb-theme-inactive-text);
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
    .tb-theme-opt svg {
      width: 12px;
      height: 12px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tb-theme-opt:hover:not(.active) {
      color: var(--tb-text);
    }
    .tb-theme-opt.active {
      background: var(--tb-theme-active-bg);
      color: var(--tb-theme-active-text);
      box-shadow: var(--tb-accent-glow);
    }

    /* Double-Bezel START Button + Hover Batch Drawer (Ref Image 10) */
    .tb-start-wrap {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: flex-end;
    }
    .tb-start-btn {
      position: relative;
      height: 36px;
      min-width: 112px;
      padding: 0 24px;
      border-radius: 999px;
      border: 1px solid var(--tb-start-outer-border);
      background: var(--tb-start-outer);
      color: var(--tb-start-text);
      font-family: "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13px;
      font-weight: 500;
      letter-spacing: 0.08em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: var(--tb-start-shadow);
      transition: border-color 0.16s ease, color 0.16s ease, transform 0.12s ease, box-shadow 0.18s ease;
    }
    .tb-start-btn::after {
      content: "";
      position: absolute;
      inset: 3px;
      border-radius: 999px;
      border: 1px solid var(--tb-start-inner-border);
      pointer-events: none;
      transition: border-color 0.16s ease;
    }
    .tb-start-btn:hover {
      border-color: var(--tb-start-hover-border);
      color: var(--tb-start-hover-text);
      box-shadow: var(--tb-start-shadow), var(--tb-accent-glow);
    }
    .tb-start-btn:hover::after {
      border-color: var(--tb-start-hover-border);
    }
    .tb-start-btn:active {
      transform: scale(0.97);
    }
    .tb-start-btn.running {
      border-color: var(--tb-accent);
      color: var(--tb-accent);
      animation: tb-start-pulse 1.5s ease-in-out infinite;
    }
    .tb-studio[data-theme="light"] .tb-start-btn.running {
      color: #ffffff;
      box-shadow: 0 0 0 3px rgba(22, 23, 26, 0.16);
    }
    @keyframes tb-start-pulse {
      0%, 100% { box-shadow: var(--tb-start-shadow), 0 0 0 0 rgba(184, 255, 44, 0.35); }
      50% { box-shadow: var(--tb-start-shadow), 0 0 18px 2px rgba(184, 255, 44, 0.32); }
    }

    /* Hover Bridge & Batch Count Popover directly below START */
    .tb-batch-pop {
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
    .tb-start-wrap:hover .tb-batch-pop,
    .tb-start-wrap:focus-within .tb-batch-pop {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0);
    }
    .tb-batch-card {
      background: var(--tb-pop-bg);
      border: 1px solid var(--tb-pop-border);
      border-radius: 12px;
      padding: 8px 10px;
      box-shadow: var(--tb-pop-shadow);
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .tb-batch-label {
      font-size: 11px;
      font-weight: 500;
      color: var(--tb-text-sub);
    }
    .tb-batch-ctrl {
      display: inline-flex;
      align-items: center;
      background: var(--tb-well);
      border: 1px solid var(--tb-well-border);
      border-radius: 8px;
      overflow: hidden;
      height: 26px;
    }
    .tb-batch-step {
      width: 24px;
      height: 100%;
      border: none;
      background: transparent;
      color: var(--tb-text-sub);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .tb-batch-step:hover {
      background: var(--tb-accent-soft);
      color: var(--tb-accent);
    }
    .tb-batch-input {
      width: 34px;
      height: 100%;
      border: none;
      border-left: 1px solid var(--tb-well-border);
      border-right: 1px solid var(--tb-well-border);
      background: transparent;
      color: var(--tb-text);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      text-align: center;
      outline: none;
      -moz-appearance: textfield;
    }
    .tb-batch-input::-webkit-inner-spin-button,
    .tb-batch-input::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }

    /* ==============================================================
       MAIN TWO-COLUMN WORKSPACE
       ============================================================== */
    .tb-main {
      flex: 1;
      min-height: 0;
      display: flex;
      gap: 18px;
    }
    .tb-left {
      width: 400px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
    }
    .tb-right {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    /* Reference Images Grid */
    .tb-grid6 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      flex-shrink: 0;
    }
    .tb-grid6.compact {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .tb-slot {
      position: relative;
      height: 112px;
      border-radius: 12px;
      border: 1px solid var(--tb-slot-border);
      background: var(--tb-slot-bg);
      overflow: hidden;
      transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    .tb-grid6.compact .tb-slot {
      height: 78px;
    }
    .tb-slot.has-img:hover {
      border-color: var(--tb-accent-border);
    }
    .tb-slot.disabled img {
      opacity: 0.25;
      filter: grayscale(1);
    }
    .tb-slot img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      cursor: pointer;
    }
    .tb-slot-badge {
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
    .tb-slot-tools {
      position: absolute;
      top: 6px;
      right: 6px;
      display: flex;
      gap: 4px;
    }
    .tb-icon-btn {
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
    .tb-icon-btn:hover {
      background: #b8ff2c;
      border-color: #b8ff2c;
      color: #09090a;
    }
    .tb-icon-btn.off {
      color: #6b6b72;
    }
    .tb-add-slot {
      border: 1px dashed var(--tb-slot-border);
      background: var(--tb-well);
      color: var(--tb-text-sub);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      font-size: 11px;
      transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;
    }
    .tb-add-slot:hover {
      border-color: var(--tb-accent-border);
      color: var(--tb-text);
      background: var(--tb-surface);
    }
    .tb-add-slot.dragover {
      border-color: var(--tb-accent);
      background: var(--tb-accent-soft);
      color: var(--tb-accent);
    }
    .tb-add-plus {
      font-size: 18px;
      font-weight: 400;
      line-height: 1;
    }

    /* Enlarged Prompt Box with Ref Image 3 Hardware Scrollbar */
    .tb-prompt-section {
      flex: 1;
      min-height: 132px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tb-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .tb-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--tb-text);
      letter-spacing: 0.02em;
    }
    .tb-sub-hint {
      font-size: 11px;
      color: var(--tb-text-sub);
    }
    .tb-clear-btn {
      border: none;
      background: transparent;
      color: var(--tb-text-sub);
      font-size: 11px;
      cursor: pointer;
      padding: 2px 5px;
      border-radius: 6px;
      transition: color 0.14s ease, background 0.14s ease;
    }
    .tb-clear-btn:hover {
      color: var(--tb-text);
      background: var(--tb-accent-soft);
    }
    .tb-textarea {
      flex: 1;
      width: 100%;
      min-height: 108px;
      resize: none;
      border-radius: 12px;
      border: 1px solid var(--tb-well-border);
      background: var(--tb-well);
      color: var(--tb-text);
      padding: 11px 12px;
      font-size: 13px;
      line-height: 1.58;
      outline: none;
      overflow-y: scroll;
      scrollbar-gutter: stable;
      scrollbar-width: thin;
      scrollbar-color: var(--tb-scroll-thumb) var(--tb-scroll-track);
      user-select: text;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .tb-textarea::placeholder {
      color: var(--tb-text-muted);
    }
    .tb-textarea:focus {
      border-color: var(--tb-well-focus-border);
      box-shadow: var(--tb-well-focus-ring);
    }
    .tb-textarea::-webkit-scrollbar {
      width: 8px;
    }
    .tb-textarea::-webkit-scrollbar-track {
      background: var(--tb-scroll-track);
      border-radius: 999px;
      margin: 6px 0;
    }
    .tb-textarea::-webkit-scrollbar-thumb {
      background: var(--tb-scroll-thumb);
      border-radius: 999px;
      border: 2px solid var(--tb-scroll-track);
    }
    .tb-textarea::-webkit-scrollbar-thumb:hover {
      background: var(--tb-scroll-thumb-hover);
    }

    /* Hardware Card Containers */
    .tb-card {
      background: var(--tb-surface);
      border: 1px solid var(--tb-surface-border);
      box-shadow: var(--tb-surface-shadow);
      border-radius: 13px;
      padding: 9px 11px;
      flex-shrink: 0;
    }
    .tb-val-num {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      color: var(--tb-accent);
      font-variant-numeric: tabular-nums;
    }

    /* Ref Image 2 + Ref Image 4: Precision Camera-Dial Fidelity Ruler */
    .tb-ruler-wrap {
      position: relative;
      margin-top: 8px;
      height: 40px;
      border-radius: 12px;
      background: var(--tb-well);
      border: 1px solid var(--tb-well-border);
      padding: 0 14px;
      display: flex;
      align-items: center;
      cursor: ew-resize;
      touch-action: none;
      overflow: hidden;
    }
    .tb-ruler-ticks {
      position: absolute;
      inset: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      pointer-events: none;
      -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
      mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
    }
    .tb-ruler-tick {
      width: 1.5px;
      height: 11px;
      border-radius: 1px;
      background: var(--tb-tick-minor);
      transition: background 0.14s ease, height 0.14s ease;
    }
    .tb-ruler-tick.major {
      height: 15px;
      background: var(--tb-tick-major);
    }
    .tb-ruler-tick.near {
      background: rgba(255, 255, 255, 0.42);
    }
    .tb-studio[data-theme="light"] .tb-ruler-tick.near {
      background: rgba(22, 23, 26, 0.48);
    }
    .tb-ruler-dot {
      position: absolute;
      top: 4px;
      width: 4.5px;
      height: 4.5px;
      border-radius: 50%;
      background: var(--tb-accent);
      box-shadow: var(--tb-accent-glow);
      transform: translateX(-50%);
      pointer-events: none;
      z-index: 4;
    }
    .tb-ruler-needle {
      position: absolute;
      top: 50%;
      width: 2px;
      height: 20px;
      border-radius: 999px;
      background: #f5f5f7;
      transform: translate(-50%, -44%);
      pointer-events: none;
      z-index: 3;
      box-shadow: 0 0 8px rgba(0, 0, 0, 0.6);
    }
    .tb-ruler-needle::before,
    .tb-ruler-needle::after {
      content: "";
      position: absolute;
      left: 50%;
      width: 4.5px;
      height: 1.5px;
      border-radius: 999px;
      background: inherit;
      transform: translateX(-50%);
    }
    .tb-ruler-needle::before { top: 0; }
    .tb-ruler-needle::after { bottom: 0; }
    .tb-studio[data-theme="light"] .tb-ruler-needle {
      background: #16171a;
      box-shadow: none;
    }
    .tb-slider-marks {
      display: flex;
      justify-content: space-between;
      margin-top: 6px;
      padding: 0 2px;
      font-size: 10.5px;
      color: var(--tb-text-muted);
    }
    .tb-slider-mark {
      cursor: pointer;
      transition: color 0.14s ease;
    }
    .tb-slider-mark:hover, .tb-slider-mark.active {
      color: var(--tb-text);
      font-weight: 600;
    }

    /* Ref Image 3: Segmented Matte Pill Control Bar */
    .tb-seg-bar {
      display: flex;
      align-items: stretch;
      margin-top: 7px;
      padding: 3px;
      border-radius: 11px;
      background: var(--tb-seg-bg);
      border: 1px solid var(--tb-seg-border);
    }
    .tb-seg-item {
      flex: 1;
      height: 30px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--tb-text-sub);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      position: relative;
      transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
    }
    .tb-seg-item + .tb-seg-item::before {
      content: "";
      position: absolute;
      left: -1px;
      top: 7px;
      bottom: 7px;
      width: 1px;
      background: var(--tb-divider);
      pointer-events: none;
    }
    .tb-seg-item.active::before,
    .tb-seg-item.active + .tb-seg-item::before {
      opacity: 0;
    }
    .tb-seg-item:hover:not(.active) {
      color: var(--tb-text);
    }
    .tb-seg-item.active {
      background: var(--tb-seg-active-bg);
      border-color: var(--tb-seg-active-border);
      color: var(--tb-seg-active-text);
    }
    .tb-tier-tag {
      font-size: 9.5px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--tb-well);
      color: var(--tb-text-sub);
    }
    .tb-seg-item.active .tb-tier-tag {
      background: var(--tb-accent-soft);
      color: var(--tb-accent);
    }

    /* ==============================================================
       RIGHT COLUMN — PREVIEW & SPLIT COMPARE STAGE
       ============================================================== */
    .tb-right-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .tb-mode-bar {
      display: inline-flex;
      padding: 3px;
      border-radius: 10px;
      background: var(--tb-seg-bg);
      border: 1px solid var(--tb-seg-border);
      gap: 2px;
    }
    .tb-mode-btn {
      height: 25px;
      padding: 0 11px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--tb-text-sub);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.14s ease;
    }
    .tb-mode-btn:hover:not(.active) {
      color: var(--tb-text);
    }
    .tb-mode-btn.active {
      background: var(--tb-seg-active-bg);
      border-color: var(--tb-seg-active-border);
      color: var(--tb-seg-active-text);
    }

    .tb-stage {
      flex: 1;
      min-height: 0;
      border-radius: 14px;
      border: 1px solid var(--tb-stage-border);
      background: var(--tb-stage-bg);
      position: relative;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tb-empty-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      color: var(--tb-text-muted);
      font-size: 12.5px;
      text-align: center;
      padding: 20px;
    }
    .tb-empty-stage svg {
      width: 34px;
      height: 34px;
      stroke: var(--tb-text-muted);
      fill: none;
      stroke-width: 1.4;
      opacity: 0.7;
    }
    .tb-cmp-wrap {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      cursor: ew-resize;
    }
    .tb-cmp-wrap.single {
      cursor: default;
    }
    .tb-cmp-img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
      user-select: none;
    }
    .tb-cmp-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 1.5px;
      background: rgba(255, 255, 255, 0.85);
      box-shadow: 0 0 10px rgba(0, 0, 0, 0.6);
      transform: translateX(-50%);
      pointer-events: none;
      z-index: 5;
    }
    .tb-cmp-knob {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: rgba(12, 12, 14, 0.86);
      border: 1.5px solid rgba(255, 255, 255, 0.72);
      color: #f3f3f4;
      transform: translate(-50%, -50%);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.55);
    }
    .tb-stage-tag {
      position: absolute;
      bottom: 10px;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(8, 8, 9, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #f3f3f4;
      font-size: 10.5px;
      font-weight: 500;
      backdrop-filter: blur(8px);
      pointer-events: none;
      z-index: 6;
    }
    .tb-stage-tag.left { left: 10px; }
    .tb-stage-tag.right { right: 10px; }

    /* Result Action Bar */
    .tb-result-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 11px;
      border-radius: 12px;
      background: var(--tb-surface);
      border: 1px solid var(--tb-surface-border);
      flex-shrink: 0;
    }
    .tb-file-info {
      font-size: 11px;
      color: var(--tb-text-sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .tb-result-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-shrink: 0;
    }
    .tb-action-btn {
      height: 29px;
      padding: 0 11px;
      border-radius: 8px;
      border: 1px solid var(--tb-btn-border);
      background: var(--tb-btn-bg);
      color: var(--tb-btn-text);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.14s ease;
    }
    .tb-action-btn:hover:not(:disabled) {
      background: var(--tb-btn-hover);
      border-color: var(--tb-accent-border);
    }
    .tb-action-btn.primary {
      background: var(--tb-btn-pri-bg);
      border-color: var(--tb-btn-pri-bg);
      color: var(--tb-btn-pri-text);
    }
    .tb-action-btn.primary:hover:not(:disabled) {
      background: var(--tb-btn-pri-hover);
    }
    .tb-action-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    /* ==============================================================
       BOTTOM SEGMENTED PROGRESS BAR (Strict Ref Image 3 Piano-Key Bars)
       ============================================================== */
    .tb-prog-dock {
      flex-shrink: 0;
      padding: 10px 14px 12px;
      border-radius: 14px;
      background: var(--tb-surface);
      border: 1px solid var(--tb-surface-border);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .tb-prog-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .tb-prog-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .tb-prog-pct {
      font-family: "Inter", "SF Pro Display", -apple-system, sans-serif;
      font-size: 20px;
      font-weight: 500;
      line-height: 1;
      color: var(--tb-text);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.03em;
    }
    .tb-prog-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--tb-divider);
      background: var(--tb-well);
      color: var(--tb-text-sub);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 10.5px;
      font-weight: 500;
    }
    .tb-prog-pill-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--tb-accent);
      box-shadow: var(--tb-accent-glow);
    }
    .tb-prog-status {
      font-size: 11px;
      font-weight: 400;
      color: var(--tb-text-muted);
    }
    .tb-prog-hint {
      font-size: 10.5px;
      color: var(--tb-text-muted);
    }
    .tb-prog-bars {
      display: grid;
      grid-template-columns: repeat(${PROGRESS_SEGMENTS}, minmax(0, 1fr));
      gap: 2px;
      height: 24px;
    }
    .tb-prog-seg {
      border-radius: 2px;
      background: var(--tb-prog-off);
      transition: background 0.14s ease;
    }
    .tb-prog-seg.filled {
      background: var(--tb-prog-on);
    }

    /* ==============================================================
       CUSTOM RIGHT-CLICK CONTEXT MENU & TOAST
       ============================================================== */
    .tb-ctx-menu {
      position: fixed;
      min-width: 158px;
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
    .tb-ctx-menu[data-theme="light"] {
      background: #ffffff;
      border-color: #d4d7de;
      box-shadow: 0 14px 32px rgba(18, 22, 30, 0.18);
    }
    .tb-ctx-item {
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
    .tb-ctx-menu[data-theme="light"] .tb-ctx-item {
      color: #16171a;
    }
    .tb-ctx-item:hover {
      background: rgba(184, 255, 44, 0.16);
      color: #b8ff2c;
    }
    .tb-ctx-menu[data-theme="light"] .tb-ctx-item:hover {
      background: #16171a;
      color: #ffffff;
    }
    .tb-ctx-kbd {
      font-size: 10px;
      opacity: 0.55;
      font-family: ui-monospace, Menlo, monospace;
    }

    .tb-toast {
      position: absolute;
      top: 56px;
      left: 50%;
      transform: translateX(-50%) translateY(-6px);
      padding: 6px 14px;
      border-radius: 999px;
      background: var(--tb-accent);
      color: var(--tb-accent-ink);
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
    .tb-drop-overlay {
      position: absolute;
      inset: 8px;
      border-radius: 16px;
      border: 2px dashed var(--tb-accent);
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
    .tb-studio[data-theme="light"] .tb-drop-overlay {
      background: rgba(244, 247, 240, 0.86);
      border-color: #2f9e18;
    }
    .tb-drop-overlay.active {
      opacity: 1;
      transform: scale(1);
    }
    .tb-drop-icon {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1.5px solid var(--tb-accent);
      background: rgba(181, 242, 42, 0.12);
      color: var(--tb-accent);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tb-studio[data-theme="light"] .tb-drop-icon {
      border-color: #2f9e18;
      background: rgba(47, 158, 24, 0.12);
      color: #2f9e18;
    }
    .tb-drop-icon svg {
      width: 22px;
      height: 22px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tb-drop-title {
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: var(--tb-accent);
    }
    .tb-studio[data-theme="light"] .tb-drop-title {
      color: #1f7a0f;
    }

    .tb-drop-overlay.is-full {
      border-color: #ff453a;
      background: rgba(24, 8, 9, 0.82);
    }
    .tb-studio[data-theme="light"] .tb-drop-overlay.is-full {
      border-color: #e03131;
      background: rgba(255, 242, 242, 0.90);
    }
    .tb-drop-overlay.is-full .tb-drop-icon {
      border-color: #ff453a;
      background: rgba(255, 69, 58, 0.14);
      color: #ff453a;
    }
    .tb-drop-overlay.is-full .tb-drop-title {
      color: #ff453a;
    }
    .tb-studio[data-theme="light"] .tb-drop-overlay.is-full .tb-drop-title {
      color: #c92a2a;
    }

    /* Per-slot direct drag-to-replace highlight */
    .tb-slot.has-img.replace-over {
      border: 2px dashed var(--tb-accent) !important;
      box-shadow: 0 0 0 3px rgba(181, 242, 42, 0.22);
    }
    .tb-slot-replace-mask {
      position: absolute;
      inset: 0;
      background: rgba(8, 10, 8, 0.76);
      backdrop-filter: blur(4px);
      color: var(--tb-accent);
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
    .tb-studio[data-theme="light"] .tb-slot-replace-mask {
      background: rgba(244, 248, 240, 0.88);
      color: #1f7a0f;
    }
    .tb-slot.has-img.replace-over .tb-slot-replace-mask {
      opacity: 1;
    }

    .tb-drop-sub {
      font-size: 11.5px;
      color: var(--tb-text-sub);
    }

    .tb-toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  `;
  document.head.appendChild(style);
}

function clamp01(v) {
  const n = Number(v);
  if (Number.isNaN(n)) return 0.5;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function normalizeTier(t) {
  const s = String(t || "2K").toUpperCase();
  return ["1K", "2K", "4K"].includes(s) ? s : "2K";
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

let activeContextMenuEl = null;
function closeActiveContextMenu() {
  if (activeContextMenuEl) {
    activeContextMenuEl.remove();
    activeContextMenuEl = null;
  }
}

function showContextMenu(x, y, theme, items) {
  closeActiveContextMenu();
  const menu = document.createElement("div");
  menu.className = "tb-ctx-menu";
  menu.dataset.theme = theme;

  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tb-ctx-item";
    const span = document.createElement("span");
    span.textContent = item.label;
    btn.appendChild(span);
    if (item.kbd) {
      const kbd = document.createElement("span");
      kbd.className = "tb-ctx-kbd";
      kbd.textContent = item.kbd;
      btn.appendChild(kbd);
    }
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      closeActiveContextMenu();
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
  activeContextMenuEl = menu;

  const dismiss = (ev) => {
    if (menu.contains(ev.target)) return;
    closeActiveContextMenu();
    window.removeEventListener("pointerdown", dismiss, true);
    window.removeEventListener("keydown", onKey, true);
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") {
      closeActiveContextMenu();
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", onKey, true);
    }
  };
  setTimeout(() => {
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", onKey, true);
  }, 0);
}

function mountWorkbenchUI(node) {
  installTurbulabWheelGuard();
  injectStyles();
  registerResultListener();
  installImagePromptStateSync();
  installComfyThemeWatcher();

  const stateWidget = node.widgets?.find((w) => w.name === "state_json");
  if (!stateWidget) return;

  stateWidget.type = "hidden";
  stateWidget.computeSize = () => [0, -4];
  stateWidget.draw = () => {};
  stateWidget.serializeValue = () => stateWidget.value;

  let state = {
    images: [],
    prompt: "",
    strength: 0.5,
    res_tier: "2K",
    theme: getSavedTheme(),
    batch_count: 1,
    last_result: null,
  };
  let cmpMode = "split";
  let splitRatio = 0.5;
  let cmpRefs = { key: "", imgBefore: null, divider: null };

  const loadFromWidget = () => {
    try {
      const parsed = JSON.parse(stateWidget.value || "{}");
      state = {
        images: Array.isArray(parsed.images) ? parsed.images.slice(0, 6) : [],
        prompt: typeof parsed.prompt === "string" ? parsed.prompt : "",
        strength: clamp01(parsed.strength ?? 0.5),
        res_tier: normalizeTier(parsed.res_tier),
        theme: normalizeTheme(parsed.theme),
        batch_count: Math.max(1, Math.min(16, Math.round(Number(parsed.batch_count) || 1))),
        last_result: parsed.last_result || null,
      };
    } catch (_) {
      state = {
        images: [],
        prompt: "",
        strength: 0.5,
        res_tier: "2K",
        theme: getSavedTheme(),
        batch_count: 1,
        last_result: null,
      };
    }
  };
  loadFromWidget();

  const syncState = () => {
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
      mountedImageNodes.set(String(node.id), () => JSON.stringify(state));
    }
    node.setDirtyCanvas(true, true);
  };

  const studio = document.createElement("div");
  studio.className = "tb-studio";
  studio.dataset.theme = state.theme;
  studio.tabIndex = -1;
  studio.addEventListener("pointerdown", (e) => {
    if (e.button === 1) return;
    e.stopPropagation();
  });
  studio.addEventListener("mousedown", (e) => {
    if (e.button === 2) e.stopPropagation();
  });

  // Toast feedback
  const toastEl = document.createElement("div");
  toastEl.className = "tb-toast";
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
  topbar.className = "tb-topbar";

  const brand = document.createElement("div");
  brand.className = "tb-brand";
  brand.innerHTML = `<span class="tb-brand-dot"></span><span class="tb-brand-title">TURBULAB</span><span class="tb-brand-sub">IMAGE STUDIO</span>`;
  topbar.appendChild(brand);

  const topControls = document.createElement("div");
  topControls.className = "tb-topbar-controls";

  // Theme Switcher Capsule (Ref Image 5 + Bi-Directional ComfyUI Linkage)
  const themeSwitch = document.createElement("div");
  themeSwitch.className = "tb-theme-switch";
  themeSwitch.title = "切换暗黑 / 白天模式（同步联动 ComfyUI 主题）";

  const darkBtn = document.createElement("button");
  darkBtn.type = "button";
  darkBtn.className = "tb-theme-opt";
  darkBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z"/></svg><span>DARK</span>`;

  const lightBtn = document.createElement("button");
  lightBtn.type = "button";
  lightBtn.className = "tb-theme-opt";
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
    syncState();
    broadcastThemeChange("dark", true);
  });
  lightBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.theme = "light";
    syncThemeUI();
    syncState();
    broadcastThemeChange("light", true);
  });
  themeSwitch.appendChild(darkBtn);
  themeSwitch.appendChild(lightBtn);
  topControls.appendChild(themeSwitch);

  // Double-Bezel START Button + Hover Batch Count Popover (Ref Image 10)
  const startWrap = document.createElement("div");
  startWrap.className = "tb-start-wrap";

  const startBtn = document.createElement("button");
  startBtn.type = "button";
  startBtn.className = "tb-start-btn";
  startBtn.textContent = "START";
  startBtn.title = "点击运行（悬停可修改单次生成数量）";
  startBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    syncState();
    const ok = await triggerComfyRun(state.batch_count);
    if (ok) {
      showToast(state.batch_count > 1 ? `已提交 ${state.batch_count} 张生成任务` : "已启动生成任务");
    }
  });
  startWrap.appendChild(startBtn);

  const batchPop = document.createElement("div");
  batchPop.className = "tb-batch-pop";
  const batchCard = document.createElement("div");
  batchCard.className = "tb-batch-card";
  const batchLabel = document.createElement("span");
  batchLabel.className = "tb-batch-label";
  batchLabel.textContent = "单次数量";
  const batchCtrl = document.createElement("div");
  batchCtrl.className = "tb-batch-ctrl";

  const minusBtn = document.createElement("button");
  minusBtn.type = "button";
  minusBtn.className = "tb-batch-step";
  minusBtn.textContent = "−";

  const batchInput = document.createElement("input");
  batchInput.type = "number";
  batchInput.min = "1";
  batchInput.max = "16";
  batchInput.className = "tb-batch-input";
  batchInput.value = String(state.batch_count);

  const plusBtn = document.createElement("button");
  plusBtn.type = "button";
  plusBtn.className = "tb-batch-step";
  plusBtn.textContent = "+";

  const setBatchCount = (val) => {
    const clamped = Math.max(1, Math.min(16, Math.round(Number(val) || 1)));
    state.batch_count = clamped;
    batchInput.value = String(clamped);
    syncState();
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

  // ===== MAIN TWO-COLUMN AREA =====
  const mainArea = document.createElement("div");
  mainArea.className = "tb-main";
  const leftCol = document.createElement("div");
  leftCol.className = "tb-left";
  const rightCol = document.createElement("div");
  rightCol.className = "tb-right";
  mainArea.appendChild(leftCol);
  mainArea.appendChild(rightCol);
  studio.appendChild(mainArea);

  // ----- LEFT COLUMN: Images Grid -----
  const imgGrid = document.createElement("div");
  imgGrid.className = "tb-grid6";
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
        syncState();
        renderAll();
      } catch (err) {
        console.error("[TURBULAB 图像编辑工作台] Replace failed:", err);
      }
      fileInput.value = "";
      return;
    }

    for (const file of valid) {
      if (state.images.length >= 6) break;
      try {
        const uploadedName = await uploadImageToComfy(file);
        state.images.push({ name: uploadedName, enabled: true });
        syncState();
        renderAll();
      } catch (err) {
        console.error("[TURBULAB 图像编辑工作台] Upload failed:", err);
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
  dropOverlay.className = "tb-drop-overlay";
  dropOverlay.innerHTML = `
    <div class="tb-drop-icon">
      <svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
    </div>
    <div class="tb-drop-title">松开上传图片</div>
    <div class="tb-drop-sub">支持本地图片或从左侧资产库直接拖入任意位置（最多 6 张）</div>
  `;
  const dropTitleEl = dropOverlay.querySelector(".tb-drop-title");
  const dropSubEl = dropOverlay.querySelector(".tb-drop-sub");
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
    const slotEl = e.target?.closest?.(".tb-slot.has-img");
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
    const slotEl = e.target?.closest?.(".tb-slot.has-img");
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
  promptSec.className = "tb-prompt-section";
  const promptHead = document.createElement("div");
  promptHead.className = "tb-section-head";
  const promptLbl = document.createElement("span");
  promptLbl.className = "tb-label";
  promptLbl.textContent = "提示词";
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "tb-clear-btn";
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
    syncState();
  });
  promptHead.appendChild(promptLbl);
  promptHead.appendChild(clearBtn);

  const promptArea = document.createElement("textarea");
  promptArea.className = "tb-textarea";
  promptArea.placeholder = "描述你想修改的光影、材质、构图或细节...";
  promptArea.value = state.prompt;
  promptArea.addEventListener("input", () => {
    state.prompt = promptArea.value;
    syncState();
  });
  promptArea.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      syncState();
      triggerComfyRun(state.batch_count);
      showToast(state.batch_count > 1 ? `已提交 ${state.batch_count} 次生成任务` : "已启动生成任务");
      return;
    }
    e.stopPropagation();
  });

  promptSec.appendChild(promptHead);
  promptSec.appendChild(promptArea);
  leftCol.appendChild(promptSec);

  // ----- LEFT COLUMN: Fidelity Tick-Ruler Slider (Ref Image 3) -----
  const fidCard = document.createElement("div");
  fidCard.className = "tb-card";
  const fidHead = document.createElement("div");
  fidHead.className = "tb-section-head";
  const fidLbl = document.createElement("span");
  fidLbl.className = "tb-label";
  fidLbl.textContent = "参考忠实度";
  const fidVal = document.createElement("span");
  fidVal.className = "tb-val-num";
  fidHead.appendChild(fidLbl);
  fidHead.appendChild(fidVal);
  fidCard.appendChild(fidHead);

  const rulerWrap = document.createElement("div");
  rulerWrap.className = "tb-ruler-wrap";
  const ticksContainer = document.createElement("div");
  ticksContainer.className = "tb-ruler-ticks";
  const TICK_COUNT = 33;
  const tickEls = [];
  for (let i = 0; i < TICK_COUNT; i++) {
    const t = document.createElement("span");
    t.className = "tb-ruler-tick" + (i % 4 === 0 ? " major" : "");
    ticksContainer.appendChild(t);
    tickEls.push(t);
  }
  const rulerDot = document.createElement("span");
  rulerDot.className = "tb-ruler-dot";
  const rulerNeedle = document.createElement("span");
  rulerNeedle.className = "tb-ruler-needle";
  rulerWrap.appendChild(ticksContainer);
  rulerWrap.appendChild(rulerDot);
  rulerWrap.appendChild(rulerNeedle);
  fidCard.appendChild(rulerWrap);

  const marksRow = document.createElement("div");
  marksRow.className = "tb-slider-marks";
  const presets = [
    { label: "更加发散", val: 0.25 },
    { label: "默认", val: 0.5 },
    { label: "贴近原图", val: 0.8 },
  ];
  const markEls = presets.map((p) => {
    const el = document.createElement("span");
    el.className = "tb-slider-mark";
    el.textContent = p.label;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      state.strength = p.val;
      renderFidelity();
      syncState();
    });
    marksRow.appendChild(el);
    return { el, val: p.val };
  });
  fidCard.appendChild(marksRow);
  leftCol.appendChild(fidCard);

  const updateFidelityFromClientX = (clientX) => {
    const rect = rulerWrap.getBoundingClientRect();
    const pad = 12;
    const usable = Math.max(1, rect.width - pad * 2);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - pad) / usable));
    state.strength = clamp01(ratio);
    renderFidelity();
    syncState();
  };

  let draggingSlider = false;
  rulerWrap.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    draggingSlider = true;
    try {
      rulerWrap.setPointerCapture(e.pointerId);
    } catch (_) {}
    updateFidelityFromClientX(e.clientX);
  });
  rulerWrap.addEventListener("pointermove", (e) => {
    if (!draggingSlider) return;
    updateFidelityFromClientX(e.clientX);
  });
  const endSliderDrag = (e) => {
    if (!draggingSlider) return;
    draggingSlider = false;
    try {
      rulerWrap.releasePointerCapture(e.pointerId);
    } catch (_) {}
  };
  rulerWrap.addEventListener("pointerup", endSliderDrag);
  rulerWrap.addEventListener("pointercancel", endSliderDrag);
  rulerWrap.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    state.strength = 0.5;
    renderFidelity();
    syncState();
    showToast("已重置为默认 0.50");
  });

  // ----- LEFT COLUMN: Output Resolution Segmented Bar (Ref Image 3) -----
  const resCard = document.createElement("div");
  resCard.className = "tb-card";
  const resHead = document.createElement("div");
  resHead.className = "tb-section-head";
  const resLbl = document.createElement("span");
  resLbl.className = "tb-label";
  resLbl.textContent = "输出像素";
  const resHint = document.createElement("span");
  resHint.className = "tb-sub-hint";
  resHint.textContent = "按原图比例";
  resHead.appendChild(resLbl);
  resHead.appendChild(resHint);
  resCard.appendChild(resHead);

  const tierBar = document.createElement("div");
  tierBar.className = "tb-seg-bar";
  const tierBtns = new Map();
  for (const tier of RES_TIERS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tb-seg-item";
    const tSpan = document.createElement("span");
    tSpan.textContent = tier.title;
    btn.appendChild(tSpan);
    if (tier.tag) {
      const tag = document.createElement("span");
      tag.className = "tb-tier-tag";
      tag.textContent = tier.tag;
      btn.appendChild(tag);
    }
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.res_tier = tier.key;
      renderTiers();
      syncState();
    });
    tierBar.appendChild(btn);
    tierBtns.set(tier.key, btn);
  }
  resCard.appendChild(tierBar);
  leftCol.appendChild(resCard);

  // ===== RIGHT COLUMN: Preview Stage & Actions =====
  const rightHead = document.createElement("div");
  rightHead.className = "tb-right-head";
  const rightLbl = document.createElement("span");
  rightLbl.className = "tb-label";
  rightLbl.textContent = "渲染结果对比";

  const modeBar = document.createElement("div");
  modeBar.className = "tb-mode-bar";
  const splitModeBtn = document.createElement("button");
  splitModeBtn.type = "button";
  splitModeBtn.className = "tb-mode-btn active";
  splitModeBtn.textContent = "滑动对比";
  const singleModeBtn = document.createElement("button");
  singleModeBtn.type = "button";
  singleModeBtn.className = "tb-mode-btn";
  singleModeBtn.textContent = "仅看成图";

  splitModeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cmpMode = "split";
    renderCompare();
  });
  singleModeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cmpMode = "single";
    renderCompare();
  });
  modeBar.appendChild(splitModeBtn);
  modeBar.appendChild(singleModeBtn);
  rightHead.appendChild(rightLbl);
  rightHead.appendChild(modeBar);
  rightCol.appendChild(rightHead);

  const stage = document.createElement("div");
  stage.className = "tb-stage";
  rightCol.appendChild(stage);

  // Right-click context menu on output preview (Copy Image / Set as Ref 1 / Download)
  stage.addEventListener("contextmenu", (e) => {
    const outUrl = buildViewUrl(state.last_result);
    if (!outUrl) return;
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, state.theme, [
      {
        label: "复制成图",
        kbd: "PNG",
        action: async () => {
          try {
            await copyImageUrlToClipboard(outUrl);
            showToast("已复制成图到剪贴板");
          } catch (err) {
            console.error("[TURBULAB 图像编辑工作台] Copy failed:", err);
            showToast("复制失败，请尝试下载原图");
          }
        },
      },
      {
        label: "设为图1继续编辑",
        action: () => setResultAsImg1(),
      },
      {
        label: "下载原图",
        action: () => downloadResultImage(),
      },
      {
        label: "新标签页打开",
        action: () => window.open(outUrl, "_blank", "noopener"),
      },
    ]);
  });

  // Result Bar
  const resultBar = document.createElement("div");
  resultBar.className = "tb-result-bar";
  const fileInfo = document.createElement("div");
  fileInfo.className = "tb-file-info";
  fileInfo.textContent = "尚未生成结果 · 右键成图可直接复制";

  const resultActions = document.createElement("div");
  resultActions.className = "tb-result-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "tb-action-btn";
  copyBtn.textContent = "复制成图";

  const setImg1Btn = document.createElement("button");
  setImg1Btn.type = "button";
  setImg1Btn.className = "tb-action-btn";
  setImg1Btn.textContent = "设为图1";

  const dlBtn = document.createElement("button");
  dlBtn.type = "button";
  dlBtn.className = "tb-action-btn primary";
  dlBtn.textContent = "下载原图";

  const setResultAsImg1 = async () => {
    const url = buildViewUrl(state.last_result);
    if (!url) return;
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      const file = new File([blob], state.last_result.filename || "turbulab_out.png", {
        type: blob.type || "image/png",
      });
      const uploadedName = await uploadImageToComfy(file);
      if (state.images.length === 0) {
        state.images.push({ name: uploadedName, enabled: true });
      } else {
        state.images[0] = { name: uploadedName, enabled: true };
      }
      syncState();
      renderAll();
      showToast("已设为图1");
    } catch (err) {
      console.error("[TURBULAB 图像编辑工作台] Set as img1 failed:", err);
      showToast("设为图1失败");
    }
  };

  const downloadResultImage = () => {
    const url = buildViewUrl(state.last_result);
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = state.last_result.filename || "turbulab_output.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  copyBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const url = buildViewUrl(state.last_result);
    if (!url) return;
    try {
      await copyImageUrlToClipboard(url);
      showToast("已复制成图到剪贴板");
    } catch (_) {
      showToast("复制失败，请尝试下载原图");
    }
  });
  setImg1Btn.addEventListener("click", (e) => {
    e.stopPropagation();
    setResultAsImg1();
  });
  dlBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    downloadResultImage();
  });

  resultActions.appendChild(copyBtn);
  resultActions.appendChild(setImg1Btn);
  resultActions.appendChild(dlBtn);
  resultBar.appendChild(fileInfo);
  resultBar.appendChild(resultActions);
  rightCol.appendChild(resultBar);

  // ===== BOTTOM SEGMENTED PROGRESS BAR (Ref Image 4) =====
  const progDock = document.createElement("div");
  progDock.className = "tb-prog-dock";
  const progHead = document.createElement("div");
  progHead.className = "tb-prog-head";
  const progLeft = document.createElement("div");
  progLeft.className = "tb-prog-left";
  const progPct = document.createElement("span");
  progPct.className = "tb-prog-pct";
  progPct.textContent = "0%";
  const progPill = document.createElement("span");
  progPill.className = "tb-prog-pill";
  progPill.innerHTML = `<span class="tb-prog-pill-dot"></span><span class="tb-prog-pill-txt">IDLE</span>`;
  const progPillTxt = progPill.querySelector(".tb-prog-pill-txt");
  const progStatus = document.createElement("span");
  progStatus.className = "tb-prog-status";
  progStatus.textContent = "就绪";
  progLeft.appendChild(progPct);
  progLeft.appendChild(progPill);
  progLeft.appendChild(progStatus);

  const progHint = document.createElement("span");
  progHint.className = "tb-prog-hint";
  progHint.textContent = "右键成图可直接复制 PNG";

  progHead.appendChild(progLeft);
  progHead.appendChild(progHint);

  const progBars = document.createElement("div");
  progBars.className = "tb-prog-bars";
  const segEls = [];
  for (let i = 0; i < PROGRESS_SEGMENTS; i++) {
    const seg = document.createElement("span");
    seg.className = "tb-prog-seg";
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
  applyProgress(sharedProgress);

  // ===== RENDER FUNCTIONS =====
  const renderImages = () => {
    imgGrid.innerHTML = "";
    imgGrid.classList.toggle("compact", state.images.length >= 3);

    state.images.forEach((item, idx) => {
      const slot = document.createElement("div");
      slot.className = "tb-slot has-img" + (item.enabled === false ? " disabled" : "");
      slot.dataset.slotIdx = String(idx);
      const replaceMask = document.createElement("div");
      replaceMask.className = "tb-slot-replace-mask";
      replaceMask.textContent = `松开替换图${idx + 1}`;

      const img = document.createElement("img");
      img.src = buildInputImgUrl(item.name);
      img.title = "点击替换图片";
      img.addEventListener("click", (e) => {
        e.stopPropagation();
        replaceTargetIndex = idx;
        fileInput.multiple = false;
        fileInput.click();
      });

      const badge = document.createElement("span");
      badge.className = "tb-slot-badge";
      badge.textContent = `图${idx + 1}`;

      const tools = document.createElement("div");
      tools.className = "tb-slot-tools";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "tb-icon-btn" + (item.enabled === false ? " off" : "");
      toggleBtn.title = item.enabled === false ? "启用此参考图" : "暂时禁用此参考图";
      toggleBtn.textContent = item.enabled === false ? "○" : "●";
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.images[idx].enabled = item.enabled === false;
        syncState();
        renderAll();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "tb-icon-btn";
      delBtn.title = "移除图片";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.images.splice(idx, 1);
        syncState();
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
      addSlot.className = "tb-slot tb-add-slot";
      addSlot.innerHTML = `<span class="tb-add-plus">+</span><span>添加图片</span>`;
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

  const renderFidelity = () => {
    const val = clamp01(state.strength);
    fidVal.textContent = val.toFixed(2);
    rulerDot.style.left = `calc(14px + (100% - 28px) * ${val})`;
    rulerNeedle.style.left = `calc(14px + (100% - 28px) * ${val})`;

    const activeIdx = Math.round(val * (TICK_COUNT - 1));
    tickEls.forEach((el, idx) => {
      el.classList.toggle("near", Math.abs(idx - activeIdx) <= 1);
    });

    let nearest = markEls[0];
    let minDiff = Infinity;
    for (const m of markEls) {
      const diff = Math.abs(m.val - val);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = m;
      }
    }
    for (const m of markEls) {
      m.el.classList.toggle("active", m === nearest && minDiff <= 0.16);
    }
  };

  const renderTiers = () => {
    const cur = normalizeTier(state.res_tier);
    for (const [key, btn] of tierBtns.entries()) {
      btn.classList.toggle("active", key === cur);
    }
  };

  const applySplitPosition = () => {
    if (!cmpRefs.imgBefore || !cmpRefs.divider) return;
    const pct = Math.max(0, Math.min(100, splitRatio * 100));
    cmpRefs.imgBefore.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    cmpRefs.divider.style.left = `${pct}%`;
  };

  const renderCompare = () => {
    splitModeBtn.classList.toggle("active", cmpMode === "split");
    singleModeBtn.classList.toggle("active", cmpMode === "single");

    const outUrl = buildViewUrl(state.last_result);
    const firstEnabled = state.images.find((im) => im.enabled !== false);
    const refUrl = firstEnabled ? buildInputImgUrl(firstEnabled.name) : "";

    copyBtn.disabled = !outUrl;
    setImg1Btn.disabled = !outUrl;
    dlBtn.disabled = !outUrl;
    fileInfo.textContent = state.last_result?.filename
      ? `已保存: ${state.last_result.filename}`
      : "尚未生成结果 · 右键成图可直接复制";

    if (!outUrl) {
      cmpRefs = { key: "", imgBefore: null, divider: null };
      stage.innerHTML = `
        <div class="tb-empty-stage">
          <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
          <div>上传参考图并输入提示词后，点击右上角 START 运行</div>
        </div>
      `;
      return;
    }

    const canSplit = cmpMode === "split" && !!refUrl;
    const renderKey = `${outUrl}|${canSplit ? refUrl : ""}|${canSplit ? "split" : "single"}`;
    if (cmpRefs.key === renderKey) {
      if (canSplit) applySplitPosition();
      return;
    }

    stage.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "tb-cmp-wrap" + (canSplit ? "" : " single");

    const imgAfter = document.createElement("img");
    imgAfter.className = "tb-cmp-img";
    imgAfter.src = outUrl;
    wrap.appendChild(imgAfter);

    if (canSplit) {
      const imgBefore = document.createElement("img");
      imgBefore.className = "tb-cmp-img";
      imgBefore.src = refUrl;
      wrap.appendChild(imgBefore);

      const divider = document.createElement("div");
      divider.className = "tb-cmp-divider";
      const knob = document.createElement("div");
      knob.className = "tb-cmp-knob";
      knob.textContent = "⇄";
      divider.appendChild(knob);
      wrap.appendChild(divider);

      const tagL = document.createElement("span");
      tagL.className = "tb-stage-tag left";
      tagL.textContent = "原图";
      const tagR = document.createElement("span");
      tagR.className = "tb-stage-tag right";
      tagR.textContent = "渲染结果";
      wrap.appendChild(tagL);
      wrap.appendChild(tagR);

      cmpRefs = { key: renderKey, imgBefore, divider };
      applySplitPosition();

      const updateSplit = (clientX) => {
        const rect = wrap.getBoundingClientRect();
        if (rect.width <= 0) return;
        splitRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        applySplitPosition();
      };
      wrap.addEventListener("pointermove", (e) => updateSplit(e.clientX));
      wrap.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        updateSplit(e.clientX);
      });
    } else {
      cmpRefs = { key: renderKey, imgBefore: null, divider: null };
    }

    stage.appendChild(wrap);
  };

  const renderAll = () => {
    syncThemeUI();
    promptArea.value = state.prompt;
    batchInput.value = String(state.batch_count);
    renderImages();
    renderFidelity();
    renderTiers();
    renderCompare();
  };

  renderAll();
  syncState();

  const onResult = (stamped) => {
    state.last_result = stamped;
    syncState();
    renderCompare();
  };
  const onGlobalTheme = (ev) => {
    const next = ev?.detail?.theme;
    if ((next === "dark" || next === "light") && state.theme !== next) {
      state.theme = next;
      syncThemeUI();
      syncState();
    }
  };

  activeWorkbenchUpdaters.add(onResult);
  activeProgressListeners.add(applyProgress);
  window.addEventListener(THEME_EVENT_NAME, onGlobalTheme);

  const domWidget = node.addDOMWidget("turbulab_workbench_ui", "custom", studio, {
    serialize: false,
    hideOnZoom: false,
  });
  domWidget.computeSize = () => [960, 720];

  node.size = [1004, 762];
  node.resizable = false;

  const origOnConfigure = node.onConfigure;
  node.onConfigure = function (...args) {
    origOnConfigure?.apply(this, args);
    if (LEGACY_TITLES.has(this.title || "")) {
      this.title = DISPLAY_TITLE;
    }
    loadFromWidget();
    renderAll();
    syncState();
  };

  const origOnRemoved = node.onRemoved;
  node.onRemoved = function (...args) {
    activeWorkbenchUpdaters.delete(onResult);
    activeProgressListeners.delete(applyProgress);
    window.removeEventListener(THEME_EVENT_NAME, onGlobalTheme);
    if (this.id != null) mountedImageNodes.delete(String(this.id));
    origOnRemoved?.apply(this, args);
  };
}

app.registerExtension({
  name: "Turbulab.Workbench.UI",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "TurbulabWorkbench") return;
    const origCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function (...args) {
      origCreated?.apply(this, args);
      if (LEGACY_TITLES.has(this.title || "")) {
        this.title = DISPLAY_TITLE;
      }
      mountWorkbenchUI(this);
    };
  },
});
