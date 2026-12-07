/**
 * TURBULAB 创作工作台 (v3.1) — Single-Card All-in-One Studio for ComfyUI
 * Path: web/turbulab_workbench.js
 *
 * Updates in v3.1:
 *   - Supports dragging images directly from ComfyUI's left Assets sidebar (已生成 / 已导入) or any browser tab
 *     onto both "+ 添加图片" and existing 图1–图6 cards (auto-fetches & uploads to input/)
 *   - Adds one-click "设为图1" button next to "下载原图" for instant iterative editing of generated results
 *   - Supports Ctrl+V / Cmd+V image paste into the workbench
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const STYLE_ID = "turbulab-workbench-styles-v31";

const RES_TIERS = [
  { key: "1K", title: "1K", tag: "" },
  { key: "2K", title: "2K", tag: "推荐" },
  { key: "4K", title: "4K", tag: "高显存" },
];

const activeWorkbenchUpdaters = new Set();
let wsListenerRegistered = false;

function registerResultListener() {
  if (wsListenerRegistered) return;
  wsListenerRegistered = true;
  api.addEventListener("turbulab.workbench.result", (ev) => {
    const info = ev?.detail;
    if (!info || !info.filename) return;
    for (const fn of activeWorkbenchUpdaters) {
      try {
        fn(info);
      } catch (_) {}
    }
  });
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .tb-studio {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      background: #ffffff;
      color: #16171a;
      border-radius: 20px;
      padding: 18px;
      margin-top: -18px;
      box-sizing: border-box;
      width: 100%;
      display: grid;
      grid-template-columns: 420px 1fr;
      gap: 18px;
      border: 1px solid rgba(0, 0, 0, 0.06);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
      user-select: none;
      overflow: hidden;
    }
    .tb-studio * { box-sizing: border-box; }
    .tb-left { display: flex; flex-direction: column; gap: 13px; }
    .tb-right { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .tb-sec-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 600;
      color: #2f3239;
      margin-bottom: 7px;
    }
    .tb-sec-note { font-size: 10.5px; font-weight: 400; color: #8c9099; }
    .tb-grid6 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; }
    .tb-card6 {
      position: relative;
      aspect-ratio: 1 / 1;
      border-radius: 12px;
      overflow: hidden;
      background: #f2f3f5;
      border: 1px solid rgba(0, 0, 0, 0.07);
      transition: all 0.15s ease;
    }
    .tb-card6.disabled { opacity: 0.40; filter: grayscale(0.85); }
    .tb-card6.replace-hover { border: 2px dashed #111214; transform: scale(0.98); }
    .tb-card6 img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
    .tb-replace-mask {
      position: absolute;
      inset: 0;
      background: rgba(17, 18, 20, 0.70);
      color: #ffffff;
      font-size: 11px;
      font-weight: 600;
      display: none;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(3px);
      pointer-events: none;
    }
    .tb-card6.replace-hover .tb-replace-mask { display: flex; }
    .tb-tag6 {
      position: absolute;
      left: 6px;
      top: 6px;
      background: rgba(17, 18, 20, 0.78);
      color: #ffffff;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 6px;
      pointer-events: none;
    }
    .tb-act6 { position: absolute; right: 5px; top: 5px; display: flex; gap: 3px; }
    .tb-btn6 {
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 50%;
      background: rgba(17, 18, 20, 0.78);
      color: #ffffff;
      font-size: 10.5px;
      cursor: pointer;
      display: grid;
      place-items: center;
      padding: 0;
    }
    .tb-btn6:hover { background: #000000; }
    .tb-btn6.off { background: rgba(135, 138, 146, 0.86); }
    .tb-drop6 {
      aspect-ratio: 1 / 1;
      border-radius: 12px;
      border: 1.5px dashed #c8ccd4;
      background: #f7f8fa;
      color: #6e727c;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 500;
      transition: all 0.15s ease;
    }
    .tb-drop6.wide { grid-column: span 3; aspect-ratio: auto; height: 124px; }
    .tb-drop6:hover, .tb-drop6.dragover { border-color: #111214; background: #eff1f4; color: #111214; }
    .tb-drop-plus { font-size: 22px; line-height: 1; }
    .tb-prompt2 {
      width: 100%;
      height: 76px;
      resize: none;
      border-radius: 11px;
      border: 1px solid rgba(0, 0, 0, 0.09);
      background: #f6f7f9;
      color: #16171a;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.5;
      padding: 9px 11px;
      outline: none;
      user-select: text;
    }
    .tb-prompt2:focus { background: #ffffff; border-color: #16171a; }
    .tb-clear-btn { border: none; background: transparent; color: #8b8e96; font-size: 10.5px; cursor: pointer; }
    .tb-clear-btn:hover { color: #111214; }
    .tb-slider2 {
      background: #fafafa;
      border: 1px solid rgba(0, 0, 0, 0.05);
      border-radius: 14px;
      padding: 11px 14px 9px;
    }
    .tb-slider2-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px; }
    .tb-slider2-val { font-family: "JetBrains Mono", "SF Mono", monospace; font-size: 12.5px; font-weight: 600; color: #111214; }
    .tb-track2-wrap { position: relative; height: 28px; display: flex; align-items: center; cursor: ew-resize; touch-action: none; }
    .tb-track2-groove {
      position: relative;
      width: 100%;
      height: 20px;
      border-radius: 999px;
      background: linear-gradient(180deg, #e9eaed 0%, #f3f4f6 40%, #f7f8f9 100%);
      box-shadow: inset 0 1.5px 3px rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }
    .tb-track2-fill {
      position: absolute;
      left: 2.5px;
      top: 2.5px;
      bottom: 2.5px;
      border-radius: 999px;
      background: linear-gradient(180deg, #494b51 0%, #18191c 28%, #050506 78%, #131417 100%);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
      pointer-events: none;
    }
    .tb-knob2 {
      position: absolute;
      top: 50%;
      width: 29px;
      height: 29px;
      border-radius: 50%;
      transform: translate(-50%, -50%);
      background: linear-gradient(180deg, #494b51 0%, #16171a 34%, #050506 86%, #141518 100%);
      box-shadow: 0 5px 14px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.18);
      display: grid;
      place-items: center;
      pointer-events: none;
    }
    .tb-knob2.dragging { transform: translate(-50%, -50%) scale(1.06); }
    .tb-knob2 svg { width: 13px; height: 13px; fill: #ffffff; }
    .tb-stops2 { display: grid; grid-template-columns: 1fr 1fr 1fr; margin-top: 7px; }
    .tb-stop2 {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      cursor: pointer;
      border: none;
      background: transparent;
      padding: 2px 0;
      font-family: inherit;
    }
    .tb-stop2-dot { width: 5px; height: 5px; border-radius: 50%; background: #9c9fa7; }
    .tb-stop2-txt { font-size: 11px; color: #8b8e96; }
    .tb-stop2.active .tb-stop2-dot { width: 6px; height: 6px; background: #111214; }
    .tb-stop2.active .tb-stop2-txt { color: #111214; font-weight: 600; }
    .tb-tier-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .tb-tier-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 9px 8px;
      border-radius: 11px;
      border: 1px solid rgba(0, 0, 0, 0.09);
      background: #f6f7f9;
      color: #2f3239;
      font-family: "JetBrains Mono", "PingFang SC", sans-serif;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .tb-tier-btn:hover { border-color: #111214; background: #eff1f4; }
    .tb-tier-btn.active { background: #111214; color: #ffffff; border-color: #111214; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18); }
    .tb-tier-tag {
      font-family: "PingFang SC", sans-serif;
      font-size: 10px;
      font-weight: 500;
      padding: 1px 5px;
      border-radius: 5px;
      background: rgba(0, 0, 0, 0.07);
      color: #6b6f79;
    }
    .tb-tier-btn.active .tb-tier-tag { background: rgba(255, 255, 255, 0.18); color: #f4f4f6; }
    .tb-cmp-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .tb-cmp-tabs { display: inline-flex; background: #f2f3f5; border-radius: 8px; padding: 2px; gap: 2px; }
    .tb-cmp-tab {
      border: none;
      background: transparent;
      color: #7c8089;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
    }
    .tb-cmp-tab.active { background: #ffffff; color: #111214; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); }
    .tb-cmp-stage {
      position: relative;
      flex: 1;
      min-height: 410px;
      border-radius: 14px;
      overflow: hidden;
      background: #f3f4f6;
      border: 1px solid rgba(0, 0, 0, 0.07);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: ew-resize;
      touch-action: none;
    }
    .tb-cmp-stage.single { cursor: default; }
    .tb-cmp-empty { color: #969aa3; font-size: 12px; text-align: center; line-height: 1.7; padding: 20px; }
    .tb-cmp-img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: #f3f4f6;
      pointer-events: none;
    }
    .tb-cmp-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      background: #ffffff;
      box-shadow: 0 0 8px rgba(0, 0, 0, 0.35);
      pointer-events: none;
      transform: translateX(-50%);
    }
    .tb-cmp-handle {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      transform: translate(-50%, -50%);
      background: #111214;
      color: #ffffff;
      font-size: 11px;
      display: grid;
      place-items: center;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.32);
      border: 1.5px solid #ffffff;
    }
    .tb-cmp-badge {
      position: absolute;
      bottom: 10px;
      background: rgba(17, 18, 20, 0.72);
      color: #ffffff;
      font-size: 10px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 6px;
      pointer-events: none;
      backdrop-filter: blur(4px);
    }
    .tb-cmp-badge.left { left: 10px; }
    .tb-cmp-badge.right { right: 10px; }
    .tb-save-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: #f6f7f9;
      border: 1px solid rgba(0, 0, 0, 0.06);
      border-radius: 11px;
      padding: 8px 12px;
    }
    .tb-save-info {
      font-family: "JetBrains Mono", "PingFang SC", sans-serif;
      font-size: 11px;
      color: #6b6f79;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .tb-footer-btns { display: flex; gap: 6px; flex-shrink: 0; }
    .tb-ghost-btn {
      border: 1px solid rgba(0, 0, 0, 0.14);
      background: #ffffff;
      color: #16171a;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 10px;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
    }
    .tb-ghost-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .tb-ghost-btn:not(:disabled):hover { border-color: #111214; background: #eff1f4; }
    .tb-dl-btn {
      border: none;
      background: #111214;
      color: #ffffff;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
    }
    .tb-dl-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .tb-dl-btn:not(:disabled):hover { background: #2c2f36; }
  `;
  document.head.appendChild(style);
}

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
}

function quantizeStrength(v, shiftKey) {
  const c = clamp01(v);
  if (shiftKey) return Math.round(c * 200) / 200;
  if (Math.abs(c - 0.5) <= 0.015) return 0.5;
  return Math.round(c * 100) / 100;
}

function normalizeTier(tier) {
  const t = String(tier || "2K").toUpperCase();
  return t === "1K" || t === "2K" || t === "4K" ? t : "2K";
}

async function uploadImageToComfy(file) {
  const body = new FormData();
  body.append("image", file);
  body.append("type", "input");
  const resp = await api.fetchApi("/upload/image", { method: "POST", body });
  if (!resp.ok) throw new Error(`Upload failed (${resp.status})`);
  const data = await resp.json();
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

async function fetchUrlAsFile(url, fallbackName = "asset.png") {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Fetch asset failed (${resp.status})`);
  const blob = await resp.blob();
  let filename = fallbackName;
  try {
    const parsed = new URL(url, window.location.origin);
    const qName = parsed.searchParams.get("filename");
    if (qName) filename = qName;
    else {
      const seg = parsed.pathname.split("/").pop();
      if (seg && seg.includes(".")) filename = decodeURIComponent(seg);
    }
  } catch (_) {}
  if (!/\.(png|jpe?g|webp|bmp|gif)$/i.test(filename)) {
    const ext = (blob.type && blob.type.split("/")[1]) || "png";
    filename = `${filename}.${ext === "jpeg" ? "jpg" : ext}`;
  }
  return new File([blob], filename, { type: blob.type || "image/png" });
}

/**
 * Extract File(s) from either OS desktop drops OR ComfyUI Assets sidebar / browser image drops!
 */
async function extractDroppedFiles(dataTransfer) {
  if (!dataTransfer) return [];

  // 1. Direct OS file drop
  const directFiles = Array.from(dataTransfer.files || []).filter((f) => f.type.startsWith("image/"));
  if (directFiles.length > 0) return directFiles;

  const candidateUrls = [];

  // 2. Check all MIME types for ComfyUI asset JSON, URLs, or HTML <img>
  const types = Array.from(dataTransfer.types || []);
  for (const t of types) {
    let raw = "";
    try {
      raw = dataTransfer.getData(t) || "";
    } catch (_) {
      continue;
    }
    if (!raw) continue;

    // Try JSON payload (e.g. ComfyUI asset sidebar custom drag data)
    if (raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
      try {
        const obj = JSON.parse(raw);
        const items = Array.isArray(obj) ? obj : [obj];
        for (const it of items) {
          if (it?.url) candidateUrls.push(it.url);
          else if (it?.src) candidateUrls.push(it.src);
          else if (it?.filename || it?.name) {
            const p = new URLSearchParams({
              filename: it.filename || it.name,
              type: it.type || "output",
            });
            if (it.subfolder) p.set("subfolder", it.subfolder);
            candidateUrls.push(api.apiURL(`/view?${p.toString()}`));
          }
        }
      } catch (_) {}
    }

    // HTML <img src="...">
    if (t === "text/html") {
      const m = raw.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (m && m[1]) candidateUrls.push(m[1].replace(/&amp;/g, "&"));
    }

    // URI list or plain URL
    if (t === "text/uri-list" || t === "text/plain") {
      const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
      for (const line of lines) {
        if (/^(https?:\/\/|\/api\/view|\/view|blob:|data:image\/)/i.test(line)) {
          candidateUrls.push(line);
        }
      }
    }
  }

  // Canonicalize & deduplicate URLs so the same dragged asset is never fetched twice
  const seenKeys = new Set();
  const uniqueUrls = [];
  for (const u of candidateUrls) {
    let key = u;
    try {
      const parsed = new URL(u, window.location.origin);
      const qFile = parsed.searchParams.get("filename");
      key = qFile ? `file:${qFile}:${parsed.searchParams.get("type") || ""}` : parsed.href;
    } catch (_) {}
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueUrls.push(u);
    }
  }
  const files = [];
  for (const u of uniqueUrls) {
    try {
      const f = await fetchUrlAsFile(u);
      files.push(f);
    } catch (err) {
      console.warn("[TURBULAB Workbench] Failed to fetch dropped asset URL:", u, err);
    }
  }
  return files;
}

function inputImageUrl(annotatedName) {
  const parts = annotatedName.split("/");
  const name = parts.pop();
  const subfolder = parts.join("/");
  const params = new URLSearchParams({ filename: name, type: "input" });
  if (subfolder) params.set("subfolder", subfolder);
  return api.apiURL(`/view?${params.toString()}`);
}

function outputImageUrl(info) {
  if (!info || !info.filename) return "";
  const params = new URLSearchParams({
    filename: info.filename,
    type: info.type || "output",
  });
  if (info.subfolder) params.set("subfolder", info.subfolder);
  return api.apiURL(`/view?${params.toString()}`);
}

function cloakNodePinsAndWires(node) {
  if (Array.isArray(node.outputs)) {
    for (const out of node.outputs) {
      if (!out) continue;
      out.label = " ";
      out.color_on = "rgba(0,0,0,0)";
      out.color_off = "rgba(0,0,0,0)";
      if (Array.isArray(out.links) && app.graph?.links) {
        for (const lid of out.links) {
          const link = app.graph.links[lid];
          if (link) link.color = "rgba(0,0,0,0)";
        }
      }
    }
  }
  if (Array.isArray(node.inputs)) {
    for (let i = node.inputs.length - 1; i >= 0; i--) {
      if (node.inputs[i]?.name === "state_json") {
        node.removeInput(i);
      }
    }
  }
  node.widgets_start_y = 2;
}

function mountWorkbenchUI(node) {
  injectStyles();
  registerResultListener();

  const stateWidget = node.widgets?.find((w) => w.name === "state_json");
  if (!stateWidget) return;

  stateWidget.type = "hidden";
  stateWidget.computeSize = () => [0, -4];
  stateWidget.draw = () => {};
  stateWidget.serializeValue = () => stateWidget.value;

  let state = { images: [], prompt: "", strength: 0.5, res_tier: "2K", last_result: null };
  let cmpMode = "split";
  let splitRatio = 0.5;

  const loadFromWidget = () => {
    try {
      const parsed = JSON.parse(stateWidget.value || "{}");
      state = {
        images: Array.isArray(parsed.images) ? parsed.images.slice(0, 6) : [],
        prompt: typeof parsed.prompt === "string" ? parsed.prompt : "",
        strength: clamp01(parsed.strength ?? 0.5),
        res_tier: normalizeTier(parsed.res_tier),
        last_result: parsed.last_result || null,
      };
    } catch (_) {
      state = { images: [], prompt: "", strength: 0.5, res_tier: "2K", last_result: null };
    }
  };
  loadFromWidget();

  const syncState = () => {
    stateWidget.value = JSON.stringify(state);
    node.setDirtyCanvas(true, true);
  };

  const root = document.createElement("div");
  root.className = "tb-studio";
  root.tabIndex = -1;
  root.addEventListener("pointerdown", (e) => e.stopPropagation());
  root.addEventListener("wheel", (e) => e.stopPropagation());

  const leftCol = document.createElement("div");
  leftCol.className = "tb-left";
  const rightCol = document.createElement("div");
  rightCol.className = "tb-right";
  root.appendChild(leftCol);
  root.appendChild(rightCol);

  // ===== LEFT COLUMN =====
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
        console.error("[TURBULAB Workbench] Replace failed:", err);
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
        console.error("[TURBULAB Workbench] Upload failed:", err);
      }
    }
    fileInput.value = "";
  };

  // Support Ctrl+V / Cmd+V pasting images into workbench
  root.addEventListener("paste", (e) => {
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

  fileInput.addEventListener("change", () => {
    const idx = replaceTargetIndex;
    replaceTargetIndex = -1;
    ingestFiles(fileInput.files, idx);
  });

  function renderImages() {
    imgGrid.innerHTML = "";
    state.images.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = `tb-card6${item.enabled ? "" : " disabled"}`;
      card.title = "拖入本地或左侧资产图直接覆盖 · 双击选图替换";

      const img = document.createElement("img");
      img.src = inputImageUrl(item.name);
      img.alt = `图${idx + 1}`;
      card.appendChild(img);

      const mask = document.createElement("div");
      mask.className = "tb-replace-mask";
      mask.textContent = `松手替换图${idx + 1}`;
      card.appendChild(mask);

      const tag = document.createElement("span");
      tag.className = "tb-tag6";
      tag.textContent = `图${idx + 1}`;
      card.appendChild(tag);

      const actions = document.createElement("div");
      actions.className = "tb-act6";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = `tb-btn6${item.enabled ? "" : " off"}`;
      toggleBtn.textContent = item.enabled ? "●" : "○";
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        item.enabled = !item.enabled;
        syncState();
        renderImages();
        renderComparer();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "tb-btn6";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.images.splice(idx, 1);
        syncState();
        renderAll();
      });

      actions.appendChild(toggleBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);

      card.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.classList.add("replace-hover");
      });
      card.addEventListener("dragleave", (e) => {
        e.stopPropagation();
        card.classList.remove("replace-hover");
      });
      card.addEventListener("drop", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove("replace-hover");
        const files = await extractDroppedFiles(e.dataTransfer);
        await ingestFiles(files, idx);
      });
      card.addEventListener("dblclick", () => {
        replaceTargetIndex = idx;
        fileInput.multiple = false;
        fileInput.click();
      });

      imgGrid.appendChild(card);
    });

    if (state.images.length < 6) {
      const drop = document.createElement("div");
      drop.className = `tb-drop6${state.images.length === 0 ? " wide" : ""}`;
      drop.innerHTML = `<span class="tb-drop-plus">+</span><span>${state.images.length === 0 ? "点击或拖入参考图 / 左侧资产（最多 6 张）" : "添加图片"}</span>`;
      drop.addEventListener("click", () => {
        replaceTargetIndex = -1;
        fileInput.multiple = true;
        fileInput.click();
      });
      drop.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        drop.classList.add("dragover");
      });
      drop.addEventListener("dragleave", (e) => {
        e.stopPropagation();
        drop.classList.remove("dragover");
      });
      drop.addEventListener("drop", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        drop.classList.remove("dragover");
        const files = await extractDroppedFiles(e.dataTransfer);
        await ingestFiles(files, -1);
      });
      imgGrid.appendChild(drop);
    }
  }

  // Prompt
  const promptSec = document.createElement("div");
  const promptHead = document.createElement("div");
  promptHead.className = "tb-sec-head";
  promptHead.innerHTML = `<span>提示词</span>`;
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "tb-clear-btn";
  clearBtn.textContent = "清空";
  promptHead.appendChild(clearBtn);

  const promptArea = document.createElement("textarea");
  promptArea.className = "tb-prompt2";
  promptArea.placeholder = "输入提示词...";
  promptArea.addEventListener("input", () => {
    state.prompt = promptArea.value;
    syncState();
  });
  clearBtn.addEventListener("click", () => {
    state.prompt = "";
    promptArea.value = "";
    syncState();
  });

  promptSec.appendChild(promptHead);
  promptSec.appendChild(promptArea);
  leftCol.appendChild(promptSec);

  // Obsidian T-Slider
  const sliderBox = document.createElement("div");
  sliderBox.className = "tb-slider2";
  sliderBox.innerHTML = `
    <div class="tb-slider2-top">
      <span style="font-size:11.5px;font-weight:600;color:#2f3239;">参考忠实度</span>
      <span class="tb-slider2-val" data-role="sval">0.50</span>
    </div>
    <div class="tb-track2-wrap" data-role="track">
      <div class="tb-track2-groove"><div class="tb-track2-fill" data-role="fill"></div></div>
      <div class="tb-knob2" data-role="knob"><svg viewBox="0 0 24 24"><path d="M4 5h16v4H14v10h-4V9H4V5z"/></svg></div>
    </div>
    <div class="tb-stops2">
      <button class="tb-stop2" data-stop="0.15" type="button"><span class="tb-stop2-dot"></span><span class="tb-stop2-txt">更加发散</span></button>
      <button class="tb-stop2" data-stop="0.5" type="button"><span class="tb-stop2-dot"></span><span class="tb-stop2-txt">默认</span></button>
      <button class="tb-stop2" data-stop="0.85" type="button"><span class="tb-stop2-dot"></span><span class="tb-stop2-txt">贴近原图</span></button>
    </div>
  `;
  leftCol.appendChild(sliderBox);

  const trackEl = sliderBox.querySelector('[data-role="track"]');
  const fillEl = sliderBox.querySelector('[data-role="fill"]');
  const knobEl = sliderBox.querySelector('[data-role="knob"]');
  const svalEl = sliderBox.querySelector('[data-role="sval"]');
  const stopBtns = sliderBox.querySelectorAll(".tb-stop2");

  function renderSlider() {
    const v = clamp01(state.strength);
    svalEl.textContent = v.toFixed(2);
    knobEl.style.left = `calc(15px + (100% - 30px) * ${v})`;
    fillEl.style.width = v <= 0.005 ? "0px" : `calc(15px + (100% - 30px) * ${v})`;
    stopBtns.forEach((btn) => {
      const s = parseFloat(btn.dataset.stop);
      const act = (s < 0.5 && v < 0.48) || (s === 0.5 && v >= 0.48 && v <= 0.52) || (s > 0.5 && v > 0.52);
      btn.classList.toggle("active", act);
    });
  }

  let isDragging = false;
  const updateSlider = (clientX, shiftKey) => {
    const rect = trackEl.getBoundingClientRect();
    const usableW = Math.max(20, rect.width - 30);
    const ratio = (clientX - rect.left - 15) / usableW;
    state.strength = quantizeStrength(ratio, shiftKey);
    syncState();
    renderSlider();
  };

  trackEl.addEventListener("pointerdown", (e) => {
    isDragging = true;
    knobEl.classList.add("dragging");
    trackEl.setPointerCapture(e.pointerId);
    updateSlider(e.clientX, e.shiftKey);
  });
  trackEl.addEventListener("pointermove", (e) => { if (isDragging) updateSlider(e.clientX, e.shiftKey); });
  trackEl.addEventListener("pointerup", (e) => {
    if (!isDragging) return;
    isDragging = false;
    knobEl.classList.remove("dragging");
    try { trackEl.releasePointerCapture(e.pointerId); } catch (_) {}
  });
  stopBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.strength = clamp01(parseFloat(btn.dataset.stop));
      syncState();
      renderSlider();
    });
  });

  // 1K / 2K / 4K
  const resSec = document.createElement("div");
  resSec.innerHTML = `<div class="tb-sec-head"><span>输出像素</span><span class="tb-sec-note">按照原图比例</span></div>`;
  const tierRow = document.createElement("div");
  tierRow.className = "tb-tier-row";
  resSec.appendChild(tierRow);
  leftCol.appendChild(resSec);

  function renderTiers() {
    tierRow.innerHTML = "";
    RES_TIERS.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tb-tier-btn${state.res_tier === t.key ? " active" : ""}`;
      btn.innerHTML = `<span>${t.title}</span>${t.tag ? `<span class="tb-tier-tag">${t.tag}</span>` : ""}`;
      btn.addEventListener("click", () => {
        state.res_tier = t.key;
        syncState();
        renderTiers();
      });
      tierRow.appendChild(btn);
    });
  }

  // ===== RIGHT COLUMN: Integrated Image Comparer + Iterate + Download =====
  const cmpBar = document.createElement("div");
  cmpBar.className = "tb-cmp-bar";
  cmpBar.innerHTML = `
    <span style="font-size:11.5px;font-weight:600;color:#2f3239;">渲染结果对比</span>
    <div class="tb-cmp-tabs">
      <button type="button" class="tb-cmp-tab active" data-cmode="split">滑动对比</button>
      <button type="button" class="tb-cmp-tab" data-cmode="result">仅看成图</button>
    </div>
  `;
  rightCol.appendChild(cmpBar);

  const cmpStage = document.createElement("div");
  cmpStage.className = "tb-cmp-stage";
  rightCol.appendChild(cmpStage);

  const saveFooter = document.createElement("div");
  saveFooter.className = "tb-save-footer";
  const saveInfo = document.createElement("span");
  saveInfo.className = "tb-save-info";
  saveInfo.textContent = "生成后自动保存至 output";

  const footerBtns = document.createElement("div");
  footerBtns.className = "tb-footer-btns";

  const useAsImg1Btn = document.createElement("button");
  useAsImg1Btn.type = "button";
  useAsImg1Btn.className = "tb-ghost-btn";
  useAsImg1Btn.textContent = "设为图1";
  useAsImg1Btn.title = "把当前生成图一键设为图1继续迭代";
  useAsImg1Btn.disabled = true;

  const dlBtn = document.createElement("button");
  dlBtn.type = "button";
  dlBtn.className = "tb-dl-btn";
  dlBtn.textContent = "下载原图";
  dlBtn.disabled = true;

  footerBtns.appendChild(useAsImg1Btn);
  footerBtns.appendChild(dlBtn);
  saveFooter.appendChild(saveInfo);
  saveFooter.appendChild(footerBtns);
  rightCol.appendChild(saveFooter);

  cmpBar.querySelectorAll(".tb-cmp-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      cmpMode = btn.dataset.cmode;
      cmpBar.querySelectorAll(".tb-cmp-tab").forEach((b) => b.classList.toggle("active", b === btn));
      renderComparer();
    });
  });

  useAsImg1Btn.addEventListener("click", async () => {
    if (!state.last_result?.filename) return;
    try {
      const url = outputImageUrl(state.last_result);
      const file = await fetchUrlAsFile(url, state.last_result.filename);
      await ingestFiles([file], state.images.length > 0 ? 0 : -1);
    } catch (err) {
      console.error("[TURBULAB Workbench] Use as image 1 failed:", err);
    }
  });

  dlBtn.addEventListener("click", () => {
    if (!state.last_result?.filename) return;
    const url = outputImageUrl(state.last_result);
    const a = document.createElement("a");
    a.href = url;
    a.download = state.last_result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });

  let cmpDragging = false;
  const updateSplit = (clientX) => {
    const rect = cmpStage.getBoundingClientRect();
    splitRatio = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / Math.max(1, rect.width)));
    renderComparer();
  };
  cmpStage.addEventListener("pointerdown", (e) => {
    if (cmpMode !== "split" || !state.last_result) return;
    cmpDragging = true;
    cmpStage.setPointerCapture(e.pointerId);
    updateSplit(e.clientX);
  });
  cmpStage.addEventListener("pointermove", (e) => { if (cmpDragging) updateSplit(e.clientX); });
  cmpStage.addEventListener("pointerup", (e) => {
    if (!cmpDragging) return;
    cmpDragging = false;
    try { cmpStage.releasePointerCapture(e.pointerId); } catch (_) {}
  });

  function renderComparer() {
    const resUrl = outputImageUrl(state.last_result);
    const firstEnabled = state.images.find((i) => i && i.enabled && i.name);
    const origUrl = firstEnabled ? inputImageUrl(firstEnabled.name) : "";

    cmpStage.innerHTML = "";
    cmpStage.classList.toggle("single", cmpMode === "result" || !resUrl);

    if (!resUrl) {
      cmpStage.innerHTML = `<div class="tb-cmp-empty">点击运行队列后<br/>渲染结果将自动显示在此处并保存到 output</div>`;
      saveInfo.textContent = "等待生成 · 自动保存至 output";
      useAsImg1Btn.disabled = true;
      dlBtn.disabled = true;
      return;
    }

    saveInfo.textContent = `已保存: ${state.last_result.filename}`;
    useAsImg1Btn.disabled = false;
    dlBtn.disabled = false;

    if (cmpMode === "result" || !origUrl) {
      const imgRes = document.createElement("img");
      imgRes.className = "tb-cmp-img";
      imgRes.src = resUrl;
      cmpStage.appendChild(imgRes);
      return;
    }

    const imgAfter = document.createElement("img");
    imgAfter.className = "tb-cmp-img";
    imgAfter.src = resUrl;
    cmpStage.appendChild(imgAfter);

    const pct = (splitRatio * 100).toFixed(2);
    const imgBefore = document.createElement("img");
    imgBefore.className = "tb-cmp-img";
    imgBefore.src = origUrl;
    imgBefore.style.clipPath = `inset(0 ${(100 - splitRatio * 100).toFixed(2)}% 0 0)`;
    cmpStage.appendChild(imgBefore);

    const divider = document.createElement("div");
    divider.className = "tb-cmp-divider";
    divider.style.left = `${pct}%`;
    divider.innerHTML = `<div class="tb-cmp-handle">⇄</div>`;
    cmpStage.appendChild(divider);

    const bL = document.createElement("span");
    bL.className = "tb-cmp-badge left";
    bL.textContent = "原图";
    const bR = document.createElement("span");
    bR.className = "tb-cmp-badge right";
    bR.textContent = "渲染结果";
    cmpStage.appendChild(bL);
    cmpStage.appendChild(bR);
  }

  function resizeNodeToFit() {
    const rows = state.images.length >= 3 ? 2 : 1;
    const domH = rows === 2 ? 575 : 465;
    domWidget.computeSize = () => [960, domH];
    node.setSize([980, domH + 22]);
  }

  function renderAll() {
    cloakNodePinsAndWires(node);
    promptArea.value = state.prompt;
    renderImages();
    renderSlider();
    renderTiers();
    renderComparer();
    resizeNodeToFit();
  }

  const domWidget = node.addDOMWidget("turbulab_workbench_ui", "div", root, {
    serialize: false,
    hideOnZoom: false,
  });

  const onResultPush = (info) => {
    state.last_result = info;
    syncState();
    renderComparer();
  };
  activeWorkbenchUpdaters.add(onResultPush);

  const origOnRemoved = node.onRemoved;
  node.onRemoved = function () {
    activeWorkbenchUpdaters.delete(onResultPush);
    if (origOnRemoved) origOnRemoved.apply(this, arguments);
  };

  node._tbReloadState = () => {
    loadFromWidget();
    renderAll();
  };

  node.title = "TURBULAB 创作工作台";
  renderAll();
  syncState();
}

app.registerExtension({
  name: "TURBULAB.Workbench",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "TurbulabWorkbench") return;

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
      if (!this._tbWorkbenchMounted) {
        this._tbWorkbenchMounted = true;
        mountWorkbenchUI(this);
      }
      return result;
    };

    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      const result = onConfigure ? onConfigure.apply(this, arguments) : undefined;
      if (this._tbReloadState) {
        this._tbReloadState();
      } else if (!this._tbWorkbenchMounted) {
        this._tbWorkbenchMounted = true;
        mountWorkbenchUI(this);
      }
      return result;
    };
  },
});
