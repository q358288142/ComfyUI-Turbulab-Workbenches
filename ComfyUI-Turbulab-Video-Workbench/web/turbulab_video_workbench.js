/**
 * TURBULAB 视频工作台 — Pure-White Minimalist Single-Card Video Studio for ComfyUI
 * Path: web/turbulab_video_workbench.js
 *
 * Features:
 *   - Zero top gap & invisible single TURBULAB_VIDEO_PIPE wire
 *   - Left: 6-image drop grid (upload, sidebar drag-in, drag-to-replace, individual hide/show ●/○, delete ×)
 *     + Prompt + Duration (seconds T-slider + quick pills) + Aspect Ratio (16:9 / 9:16 / 3:4 / 4:3 / 1:1)
 *     + P-tier Resolution (480p / 540p / 720p / 1080p — zero megapixels!)
 *   - Right: Auto-capturing Video Preview Player (automatically catches any SaveVideo / VHS_VideoCombine output!) + Download button
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const STYLE_ID = "turbulab-video-workbench-styles-v1";

const RATIOS = ["16:9", "9:16", "3:4", "4:3", "1:1"];
const QUALITIES = [
  { key: "480p", title: "480p", tag: "8G流畅", shortSide: 480 },
  { key: "540p", title: "540p", tag: "12G推荐", shortSide: 544 },
  { key: "720p", title: "720p", tag: "高清", shortSide: 704 },
  { key: "1080p", title: "1080p", tag: "高显存", shortSide: 1088 },
];

const RATIO_NUM = {
  "16:9": [16, 9],
  "9:16": [9, 16],
  "3:4": [3, 4],
  "4:3": [4, 3],
  "1:1": [1, 1],
};

const activeVideoUpdaters = new Set();
let videoListenerRegistered = false;

function registerVideoListener() {
  if (videoListenerRegistered) return;
  videoListenerRegistered = true;
  // Automatically catch generated video outputs from SaveVideo / VHS_VideoCombine / ComfyUI executed events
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
    for (const fn of activeVideoUpdaters) {
      try {
        fn(vid);
      } catch (_) {}
    }
  });
}

function align32(v) {
  return Math.max(64, Math.round(v / 32) * 32);
}

function computeWH(ratioKey, qualityKey) {
  const [rw, rh] = RATIO_NUM[ratioKey] || [3, 4];
  const q = QUALITIES.find((x) => x.key === qualityKey) || QUALITIES[0];
  const s = q.shortSide;
  if (rw <= rh) return [align32(s), align32(s * (rh / rw))];
  return [align32(s * (rw / rh)), align32(s)];
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .tb-vstudio {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      background: #ffffff;
      color: #16171a;
      border-radius: 20px;
      padding: 18px;
      margin-top: -18px;
      box-sizing: border-box;
      width: 100%;
      display: grid;
      grid-template-columns: 430px 1fr;
      gap: 18px;
      border: 1px solid rgba(0, 0, 0, 0.06);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
      user-select: none;
      overflow: hidden;
    }
    .tb-vstudio * { box-sizing: border-box; }
    .tb-vl { display: flex; flex-direction: column; gap: 12px; }
    .tb-vr { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .tb-vh {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 600;
      color: #2f3239;
      margin-bottom: 6px;
    }
    .tb-vn { font-size: 10.5px; font-weight: 400; color: #8c9099; font-family: "JetBrains Mono", "PingFang SC", sans-serif; }
    .tb-vgrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; }
    .tb-vcard {
      position: relative;
      aspect-ratio: 1 / 1;
      border-radius: 12px;
      overflow: hidden;
      background: #f2f3f5;
      border: 1px solid rgba(0, 0, 0, 0.07);
      transition: all 0.15s ease;
    }
    .tb-vcard.disabled { opacity: 0.38; filter: grayscale(0.9); }
    .tb-vcard.replace-hover { border: 2px dashed #111214; transform: scale(0.98); }
    .tb-vcard img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
    .tb-vmask {
      position: absolute;
      inset: 0;
      background: rgba(17, 18, 20, 0.72);
      color: #ffffff;
      font-size: 11px;
      font-weight: 600;
      display: none;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(3px);
      pointer-events: none;
    }
    .tb-vcard.replace-hover .tb-vmask { display: flex; }
    .tb-vtag {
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
    .tb-vact { position: absolute; right: 5px; top: 5px; display: flex; gap: 3px; }
    .tb-vbtn {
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
    }
    .tb-vbtn:hover { background: #000000; }
    .tb-vbtn.off { background: rgba(135, 138, 146, 0.86); }
    .tb-vdrop {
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
    }
    .tb-vdrop.wide { grid-column: span 3; aspect-ratio: auto; height: 118px; }
    .tb-vdrop:hover, .tb-vdrop.dragover { border-color: #111214; background: #eff1f4; color: #111214; }
    .tb-vprompt {
      width: 100%;
      height: 74px;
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
    .tb-vprompt:focus { background: #ffffff; border-color: #16171a; }
    .tb-vlink { border: none; background: transparent; color: #8b8e96; font-size: 10.5px; cursor: pointer; }
    .tb-vlink:hover { color: #111214; }
    /* Seconds Slider */
    .tb-vslider {
      background: #fafafa;
      border: 1px solid rgba(0, 0, 0, 0.05);
      border-radius: 13px;
      padding: 10px 13px;
    }
    .tb-vtrack-wrap { position: relative; height: 26px; display: flex; align-items: center; cursor: ew-resize; touch-action: none; }
    .tb-vgroove {
      position: relative;
      width: 100%;
      height: 18px;
      border-radius: 999px;
      background: linear-gradient(180deg, #e9eaed 0%, #f3f4f6 40%, #f7f8f9 100%);
      box-shadow: inset 0 1.5px 3px rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }
    .tb-vfill {
      position: absolute;
      left: 2.5px;
      top: 2.5px;
      bottom: 2.5px;
      border-radius: 999px;
      background: linear-gradient(180deg, #494b51 0%, #18191c 28%, #050506 78%);
      pointer-events: none;
    }
    .tb-vknob {
      position: absolute;
      top: 50%;
      width: 27px;
      height: 27px;
      border-radius: 50%;
      transform: translate(-50%, -50%);
      background: linear-gradient(180deg, #494b51 0%, #16171a 34%, #050506 86%);
      box-shadow: 0 5px 12px rgba(0, 0, 0, 0.28);
      display: grid;
      place-items: center;
      pointer-events: none;
    }
    .tb-vknob svg { width: 12px; height: 12px; fill: #ffffff; }
    .tb-sec-pills { display: flex; gap: 5px; margin-top: 8px; }
    .tb-vpill {
      flex: 1;
      border: 1px solid rgba(0, 0, 0, 0.08);
      background: #ffffff;
      color: #4f525c;
      font-family: "JetBrains Mono", "PingFang SC", sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 6px 4px;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
    }
    .tb-vpill:hover { border-color: #111214; color: #111214; }
    .tb-vpill.active { background: #111214; color: #ffffff; border-color: #111214; }
    .tb-vpill-sub { font-family: "PingFang SC", sans-serif; font-size: 9.5px; font-weight: 400; opacity: 0.78; }
    .tb-vrow5 { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
    .tb-vrow4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    /* Right Video Stage */
    .tb-vstage {
      position: relative;
      flex: 1;
      min-height: 430px;
      border-radius: 14px;
      overflow: hidden;
      background: #111215;
      border: 1px solid rgba(0, 0, 0, 0.08);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tb-vstage video {
      width: 100%;
      height: 100%;
      max-height: 490px;
      object-fit: contain;
      display: block;
    }
    .tb-vempty {
      color: #8c9099;
      font-size: 12px;
      text-align: center;
      line-height: 1.7;
      padding: 20px;
    }
    .tb-vfoot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: #f6f7f9;
      border: 1px solid rgba(0, 0, 0, 0.06);
      border-radius: 11px;
      padding: 8px 12px;
    }
    .tb-vinfo {
      font-family: "JetBrains Mono", "PingFang SC", sans-serif;
      font-size: 11px;
      color: #6b6f79;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .tb-vdl {
      border: none;
      background: #111214;
      color: #ffffff;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 13px;
      border-radius: 8px;
      cursor: pointer;
    }
    .tb-vdl:disabled { opacity: 0.35; cursor: not-allowed; }
  `;
  document.head.appendChild(style);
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
  if (!resp.ok) throw new Error(`Fetch failed (${resp.status})`);
  const blob = await resp.blob();
  let filename = fallbackName;
  try {
    const parsed = new URL(url, window.location.origin);
    const qName = parsed.searchParams.get("filename");
    if (qName) filename = qName;
  } catch (_) {}
  if (!/\.(png|jpe?g|webp|bmp|gif)$/i.test(filename)) filename = `${filename}.png`;
  return new File([blob], filename, { type: blob.type || "image/png" });
}

async function extractDroppedFiles(dataTransfer) {
  if (!dataTransfer) return [];
  const direct = Array.from(dataTransfer.files || []).filter((f) => f.type.startsWith("image/"));
  if (direct.length > 0) return direct;

  const candidateUrls = [];
  for (const t of Array.from(dataTransfer.types || [])) {
    let raw = "";
    try { raw = dataTransfer.getData(t) || ""; } catch (_) { continue; }
    if (!raw) continue;
    if (raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
      try {
        const obj = JSON.parse(raw);
        for (const it of Array.isArray(obj) ? obj : [obj]) {
          if (it?.url) candidateUrls.push(it.url);
          else if (it?.filename || it?.name) {
            const p = new URLSearchParams({ filename: it.filename || it.name, type: it.type || "output" });
            if (it.subfolder) p.set("subfolder", it.subfolder);
            candidateUrls.push(api.apiURL(`/view?${p.toString()}`));
          }
        }
      } catch (_) {}
    }
    if (t === "text/html") {
      const m = raw.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (m && m[1]) candidateUrls.push(m[1].replace(/&amp;/g, "&"));
    }
    if (t === "text/uri-list" || t === "text/plain") {
      for (const line of raw.split(/\r?\n/).map((s) => s.trim())) {
        if (/^(https?:\/\/|\/api\/view|\/view|blob:|data:image\/)/i.test(line)) candidateUrls.push(line);
      }
    }
  }

  // Sidebar/browser drag always represents 1 single image — prefer full /view URL and stop after 1st success
  const sortedUrls = [...new Set(candidateUrls)].sort((a, b) => {
    const aFull = /\/view\?.*filename=/i.test(a) && !/preview/i.test(a) ? 0 : 1;
    const bFull = /\/view\?.*filename=/i.test(b) && !/preview/i.test(b) ? 0 : 1;
    return aFull - bFull;
  });
  for (const u of sortedUrls) {
    try {
      const f = await fetchUrlAsFile(u);
      return [f];
    } catch (_) {}
  }
  return [];
}

function inputImageUrl(name) {
  const parts = name.split("/");
  const fname = parts.pop();
  const sub = parts.join("/");
  const p = new URLSearchParams({ filename: fname, type: "input" });
  if (sub) p.set("subfolder", sub);
  return api.apiURL(`/view?${p.toString()}`);
}

function outputMediaUrl(info) {
  if (!info || !info.filename) return "";
  const p = new URLSearchParams({ filename: info.filename, type: info.type || "output" });
  if (info.subfolder) p.set("subfolder", info.subfolder);
  return api.apiURL(`/view?${p.toString()}`);
}

function cloakVideoNode(node) {
  if (Array.isArray(node.outputs)) {
    for (const out of node.outputs) {
      if (!out) continue;
      out.label = " ";
      out.color_on = "rgba(0,0,0,0)";
      out.color_off = "rgba(0,0,0,0)";
      if (Array.isArray(out.links) && app.graph?.links) {
        for (const lid of out.links) {
          const l = app.graph.links[lid];
          if (l) l.color = "rgba(0,0,0,0)";
        }
      }
    }
  }
  if (Array.isArray(node.inputs)) {
    for (let i = node.inputs.length - 1; i >= 0; i--) {
      if (node.inputs[i]?.name === "state_json") node.removeInput(i);
    }
  }
  node.widgets_start_y = 2;
}

function mountVideoWorkbench(node) {
  injectStyles();
  registerVideoListener();

  const stateWidget = node.widgets?.find((w) => w.name === "state_json");
  if (!stateWidget) return;

  stateWidget.type = "hidden";
  stateWidget.computeSize = () => [0, -4];
  stateWidget.draw = () => {};
  stateWidget.serializeValue = () => stateWidget.value;

  let state = { images: [], prompt: "", seconds: 5, ratio: "3:4", quality: "480p", last_video: null };

  const loadFromWidget = () => {
    try {
      const p = JSON.parse(stateWidget.value || "{}");
      state = {
        images: Array.isArray(p.images) ? p.images.slice(0, 6) : [],
        prompt: typeof p.prompt === "string" ? p.prompt : "",
        seconds: Math.max(1, Math.min(20, Math.round(Number(p.seconds) || 5))),
        ratio: RATIOS.includes(p.ratio) ? p.ratio : "3:4",
        quality: QUALITIES.some((q) => q.key === p.quality) ? p.quality : "480p",
        last_video: p.last_video || null,
      };
    } catch (_) {}
  };
  loadFromWidget();

  const syncState = () => {
    stateWidget.value = JSON.stringify(state);
    node.setDirtyCanvas(true, true);
  };

  const root = document.createElement("div");
  root.className = "tb-vstudio";
  root.addEventListener("pointerdown", (e) => e.stopPropagation());
  root.addEventListener("wheel", (e) => e.stopPropagation());

  const left = document.createElement("div");
  left.className = "tb-vl";
  const right = document.createElement("div");
  right.className = "tb-vr";
  root.appendChild(left);
  root.appendChild(right);

  // 1. 6-image Reference Grid
  const imgSec = document.createElement("div");
  const imgHead = document.createElement("div");
  imgHead.className = "tb-vh";
  const imgModeNote = document.createElement("span");
  imgModeNote.className = "tb-vn";
  imgHead.innerHTML = `<span>参考图</span>`;
  imgHead.appendChild(imgModeNote);
  const imgGrid = document.createElement("div");
  imgGrid.className = "tb-vgrid";
  imgSec.appendChild(imgHead);
  imgSec.appendChild(imgGrid);
  left.appendChild(imgSec);

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.style.display = "none";
  left.appendChild(fileInput);

  let replaceIdx = -1;
  const ingestFiles = async (files, targetIdx = -1) => {
    const valid = Array.from(files || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (valid.length === 0) return;
    if (targetIdx >= 0 && targetIdx < state.images.length) {
      try {
        const up = await uploadImageToComfy(valid[0]);
        state.images[targetIdx] = { name: up, enabled: state.images[targetIdx].enabled !== false };
        syncState();
        renderAll();
      } catch (e) { console.error(e); }
      fileInput.value = "";
      return;
    }
    for (const f of valid) {
      if (state.images.length >= 6) break;
      try {
        const up = await uploadImageToComfy(f);
        state.images.push({ name: up, enabled: true });
        syncState();
        renderAll();
      } catch (e) { console.error(e); }
    }
    fileInput.value = "";
  };

  fileInput.addEventListener("change", () => {
    const i = replaceIdx;
    replaceIdx = -1;
    ingestFiles(fileInput.files, i);
  });

  function renderImages() {
    const activeCnt = state.images.filter((i) => i.enabled).length;
    imgModeNote.textContent =
      activeCnt === 0 ? "文生视频" : activeCnt === 1 ? "单图 · 图生视频" : activeCnt === 2 ? "双图 · 首尾帧" : `${activeCnt} 图 · 多图融合参考`;

    imgGrid.innerHTML = "";
    state.images.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = `tb-vcard${item.enabled ? "" : " disabled"}`;
      card.innerHTML = `<img src="${inputImageUrl(item.name)}" alt="图${idx + 1}" /><div class="tb-vmask">松手替换图${idx + 1}</div><span class="tb-vtag">图${idx + 1}</span>`;
      const act = document.createElement("div");
      act.className = "tb-vact";

      const tBtn = document.createElement("button");
      tBtn.type = "button";
      tBtn.className = `tb-vbtn${item.enabled ? "" : " off"}`;
      tBtn.textContent = item.enabled ? "●" : "○";
      tBtn.title = item.enabled ? "点击隐藏/关闭此图" : "点击启用此图";
      tBtn.addEventListener("click", (e) => { e.stopPropagation(); item.enabled = !item.enabled; syncState(); renderImages(); });

      const dBtn = document.createElement("button");
      dBtn.type = "button";
      dBtn.className = "tb-vbtn";
      dBtn.textContent = "×";
      dBtn.addEventListener("click", (e) => { e.stopPropagation(); state.images.splice(idx, 1); syncState(); renderAll(); });

      act.appendChild(tBtn);
      act.appendChild(dBtn);
      card.appendChild(act);

      card.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); card.classList.add("replace-hover"); });
      card.addEventListener("dragleave", (e) => { e.stopPropagation(); card.classList.remove("replace-hover"); });
      card.addEventListener("drop", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove("replace-hover");
        await ingestFiles(await extractDroppedFiles(e.dataTransfer), idx);
      });
      card.addEventListener("dblclick", () => { replaceIdx = idx; fileInput.multiple = false; fileInput.click(); });
      imgGrid.appendChild(card);
    });

    if (state.images.length < 6) {
      const drop = document.createElement("div");
      drop.className = `tb-vdrop${state.images.length === 0 ? " wide" : ""}`;
      drop.innerHTML = `<span style="font-size:22px;line-height:1;">+</span><span>${state.images.length === 0 ? "点击或拖入参考图（1图生视频 / 2图首尾帧 / 最多6图）" : "添加图片"}</span>`;
      drop.addEventListener("click", () => { replaceIdx = -1; fileInput.multiple = true; fileInput.click(); });
      drop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add("dragover"); });
      drop.addEventListener("dragleave", (e) => { e.stopPropagation(); drop.classList.remove("dragover"); });
      drop.addEventListener("drop", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        drop.classList.remove("dragover");
        await ingestFiles(await extractDroppedFiles(e.dataTransfer), -1);
      });
      imgGrid.appendChild(drop);
    }
  }

  // 2. Prompt
  const pSec = document.createElement("div");
  const pHead = document.createElement("div");
  pHead.className = "tb-vh";
  pHead.innerHTML = `<span>视频提示词</span>`;
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "tb-vlink";
  clearBtn.textContent = "清空";
  pHead.appendChild(clearBtn);
  const pArea = document.createElement("textarea");
  pArea.className = "tb-vprompt";
  pArea.placeholder = "输入运镜、主体动作与光影提示词...";
  pArea.addEventListener("input", () => { state.prompt = pArea.value; syncState(); });
  clearBtn.addEventListener("click", () => { state.prompt = ""; pArea.value = ""; syncState(); });
  pSec.appendChild(pHead);
  pSec.appendChild(pArea);
  left.appendChild(pSec);

  // 3. Duration (Seconds: 3s - 15s)
  const sBox = document.createElement("div");
  sBox.className = "tb-vslider";
  sBox.innerHTML = `
    <div class="tb-vh" style="margin-bottom:8px;">
      <span>视频时长</span>
      <span class="tb-vn" data-role="secval" style="color:#111214;font-weight:600;">5 秒</span>
    </div>
    <div class="tb-vtrack-wrap" data-role="strack">
      <div class="tb-vgroove"><div class="tb-vfill" data-role="sfill"></div></div>
      <div class="tb-vknob" data-role="sknob"><svg viewBox="0 0 24 24"><path d="M4 5h16v4H14v10h-4V9H4V5z"/></svg></div>
    </div>
    <div class="tb-sec-pills" data-role="spills"></div>
  `;
  left.appendChild(sBox);

  const sTrack = sBox.querySelector('[data-role="strack"]');
  const sFill = sBox.querySelector('[data-role="sfill"]');
  const sKnob = sBox.querySelector('[data-role="sknob"]');
  const sVal = sBox.querySelector('[data-role="secval"]');
  const sPills = sBox.querySelector('[data-role="spills"]');

  function renderSeconds() {
    const sec = Math.max(3, Math.min(15, Math.round(state.seconds)));
    const ratio = (sec - 3) / 12;
    sVal.textContent = `${sec} 秒`;
    sKnob.style.left = `calc(14px + (100% - 28px) * ${ratio})`;
    sFill.style.width = ratio <= 0.01 ? "0px" : `calc(14px + (100% - 28px) * ${ratio})`;

    sPills.innerHTML = "";
    [
      { s: 5, label: "5s" },
      { s: 8, label: "8s", sub: "8G" },
      { s: 10, label: "10s" },
      { s: 15, label: "15s", sub: "12G+" },
    ].forEach((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `tb-vpill${sec === p.s ? " active" : ""}`;
      b.innerHTML = `<span>${p.label}</span>${p.sub ? `<span class="tb-vpill-sub">${p.sub}</span>` : ""}`;
      b.addEventListener("click", () => { state.seconds = p.s; syncState(); renderSeconds(); });
      sPills.appendChild(b);
    });
  }

  let secDrag = false;
  const updateSec = (cx) => {
    const r = sTrack.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (cx - r.left - 14) / Math.max(20, r.width - 28)));
    state.seconds = Math.round(3 + t * 12);
    syncState();
    renderSeconds();
  };
  sTrack.addEventListener("pointerdown", (e) => { secDrag = true; sTrack.setPointerCapture(e.pointerId); updateSec(e.clientX); });
  sTrack.addEventListener("pointermove", (e) => { if (secDrag) updateSec(e.clientX); });
  sTrack.addEventListener("pointerup", (e) => { secDrag = false; try { sTrack.releasePointerCapture(e.pointerId); } catch (_) {} });

  // 4. Aspect Ratio + P-tier Quality
  const rSec = document.createElement("div");
  const rHead = document.createElement("div");
  rHead.className = "tb-vh";
  const whNote = document.createElement("span");
  whNote.className = "tb-vn";
  rHead.innerHTML = `<span>画面比例 & 清晰度</span>`;
  rHead.appendChild(whNote);
  const ratioRow = document.createElement("div");
  ratioRow.className = "tb-vrow5";
  const qualRow = document.createElement("div");
  qualRow.className = "tb-vrow4";
  qualRow.style.marginTop = "7px";
  rSec.appendChild(rHead);
  rSec.appendChild(ratioRow);
  rSec.appendChild(qualRow);
  left.appendChild(rSec);

  function renderRatioQuality() {
    const [w, h] = computeWH(state.ratio, state.quality);
    whNote.textContent = `${state.quality} · ${w}×${h}`;

    ratioRow.innerHTML = "";
    RATIOS.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `tb-vpill${state.ratio === r ? " active" : ""}`;
      b.textContent = r;
      b.addEventListener("click", () => { state.ratio = r; syncState(); renderRatioQuality(); });
      ratioRow.appendChild(b);
    });

    qualRow.innerHTML = "";
    QUALITIES.forEach((q) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `tb-vpill${state.quality === q.key ? " active" : ""}`;
      b.innerHTML = `<span>${q.title}</span><span class="tb-vpill-sub">${q.tag}</span>`;
      b.addEventListener("click", () => { state.quality = q.key; syncState(); renderRatioQuality(); });
      qualRow.appendChild(b);
    });
  }

  // ===== RIGHT COLUMN: Video Preview Player + Download =====
  const vHead = document.createElement("div");
  vHead.className = "tb-vh";
  vHead.innerHTML = `<span>视频预览</span><span class="tb-vn">自动捕获最新成片</span>`;
  right.appendChild(vHead);

  const vStage = document.createElement("div");
  vStage.className = "tb-vstage";
  right.appendChild(vStage);

  const vFoot = document.createElement("div");
  vFoot.className = "tb-vfoot";
  const vInfo = document.createElement("span");
  vInfo.className = "tb-vinfo";
  vInfo.textContent = "等待生成视频...";
  const vDl = document.createElement("button");
  vDl.type = "button";
  vDl.className = "tb-vdl";
  vDl.textContent = "下载视频";
  vDl.disabled = true;
  vFoot.appendChild(vInfo);
  vFoot.appendChild(vDl);
  right.appendChild(vFoot);

  vDl.addEventListener("click", () => {
    if (!state.last_video?.filename) return;
    const a = document.createElement("a");
    a.href = outputMediaUrl(state.last_video);
    a.download = state.last_video.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });

  function renderVideo() {
    const url = outputMediaUrl(state.last_video);
    vStage.innerHTML = "";
    if (!url) {
      vStage.innerHTML = `<div class="tb-vempty">点击运行队列后<br/>生成的视频将自动在此循环播放</div>`;
      vInfo.textContent = "等待生成视频...";
      vDl.disabled = true;
      return;
    }
    vInfo.textContent = `已保存: ${state.last_video.filename}`;
    vDl.disabled = false;
    if (/\.gif$/i.test(state.last_video.filename)) {
      vStage.innerHTML = `<img src="${url}" style="width:100%;height:100%;object-fit:contain;" />`;
    } else {
      const vid = document.createElement("video");
      vid.src = url;
      vid.controls = true;
      vid.autoplay = true;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      vStage.appendChild(vid);
    }
  }

  function resizeNode() {
    const rows = state.images.length >= 3 ? 2 : 1;
    const domH = rows === 2 ? 640 : 525;
    domWidget.computeSize = () => [960, domH];
    node.setSize([980, domH + 22]);
  }

  function renderAll() {
    cloakVideoNode(node);
    pArea.value = state.prompt;
    renderImages();
    renderSeconds();
    renderRatioQuality();
    renderVideo();
    resizeNode();
  }

  const domWidget = node.addDOMWidget("turbulab_video_ui", "div", root, { serialize: false, hideOnZoom: false });

  const onVideoReady = (info) => {
    state.last_video = info;
    syncState();
    renderVideo();
  };
  activeVideoUpdaters.add(onVideoReady);

  const origRem = node.onRemoved;
  node.onRemoved = function () {
    activeVideoUpdaters.delete(onVideoReady);
    if (origRem) origRem.apply(this, arguments);
  };

  node._tbVideoReload = () => { loadFromWidget(); renderAll(); };
  node.title = "TURBULAB 视频工作台";
  renderAll();
  syncState();
}

app.registerExtension({
  name: "TURBULAB.VideoWorkbench",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "TurbulabVideoWorkbench") return;
    const origCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = origCreated ? origCreated.apply(this, arguments) : undefined;
      if (!this._tbVidMounted) { this._tbVidMounted = true; mountVideoWorkbench(this); }
      return r;
    };
    const origCfg = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      const r = origCfg ? origCfg.apply(this, arguments) : undefined;
      if (this._tbVideoReload) this._tbVideoReload();
      else if (!this._tbVidMounted) { this._tbVidMounted = true; mountVideoWorkbench(this); }
      return r;
    };
  },
});
