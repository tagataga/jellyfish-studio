/**
 * Jellyfish Studio · 纯净演奏台（Stage Mode）+ 双页迷你谱架（Score Stand）
 * - 全球任何语言钢琴手一眼秒懂的纯音乐符号与图式 UI：
 *   * 双排 88 键 vs 单排等比大键 SVG 图式切换器 + 半屏拉伸图标
 *   * 花体 Ped. 延音踏板 + 锁图标
 *   * 实时 pp / mf / ff 三层施坦威力度层指示灯
 *   * A4 440 / 442 Hz · Dry / Salon / Hall · gliss. · 五线谱图标 · 双页谱架图标 · 全屏图标
 * - 上半屏可切换实时大谱表与双页 PDF 乐谱架，支持打开本地 PDF。
 */

import { ChordDetector, formatNote } from "../core/chord-detector.js";
import { transcribe } from "../core/notation.js";
import { DEFAULT_CLOCK } from "../core/metronome.js";
import { bindMetronome } from "./metronome-panel.js";
import { renderStaffSvg } from "./staff-svg.js";
import { exportMidiFile, exportScorePdfFile } from "./export-utils.js";
import { parseMidiArrayBuffer } from "../core/demo-repertoire.js";
import { buildRepertoireCatalog, makePackStyleId } from "../core/repertoire-packs.js";
import { createPackStore } from "./pack-store.js";

const SPACE_OPTIONS = [
  { id: "dry", label: "Dry" }, { id: "salon", label: "Salon" }, { id: "hall", label: "Hall" },
];

export function buildOneLineJellyfishSvg(idPrefix = "jf") {
  return `
    <svg class="jf-svg stage-jellyfish-svg" viewBox="0 0 360 400" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${idPrefix}-stroke" x1="60" y1="40" x2="300" y2="360" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="var(--jf-glow-a)" stop-opacity="0.92" />
          <stop offset="52%" stop-color="var(--jf-glow-b)" stop-opacity="0.72" />
          <stop offset="100%" stop-color="var(--jf-glow-c)" stop-opacity="0.45" />
        </linearGradient>
      </defs>
      <circle class="jf-ripple jf-ripple--1" cx="180" cy="138" r="56" />
      <circle class="jf-ripple jf-ripple--2" cx="180" cy="138" r="88" />
      <path
        class="jf-monoline"
        stroke="url(#${idPrefix}-stroke)"
        stroke-width="2.1"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M 118 352
           C 104 310, 128 274, 114 236
           C 104 208, 86 192, 92 170
           C 96 154, 110 156, 102 138
           C 94 114, 124 58, 182 56
           C 242 54, 272 110, 260 144
           C 252 164, 232 168, 214 162
           C 194 156, 174 174, 152 164
           C 132 155, 114 166, 112 146
           C 110 120, 140 84, 182 84
           C 218 84, 238 112, 232 138
           C 226 164, 188 164, 174 196
           C 160 228, 182 264, 166 306
           C 156 332, 166 356, 174 374
           C 182 346, 198 318, 196 280
           C 194 242, 208 214, 224 188
           C 238 166, 250 184, 242 214
           C 234 244, 254 276, 238 320
           C 230 342, 236 358, 244 368"
      />
    </svg>
  `;
}

// 全球钢琴手一眼看懂的纯图标（双排 88 键 vs 单排等比放大）
export const ICON_DUAL_88 = `
  <svg viewBox="0 0 24 16" width="20" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1" y="1" width="22" height="6" rx="1"/>
    <path d="M4.5 1v3.6M7.5 1v3.6M11.5 1v3.6M14.5 1v3.6M17.5 1v3.6M20 1v3.6" stroke-width="1.4"/>
    <rect x="1" y="9" width="22" height="6" rx="1"/>
    <path d="M4.5 9v3.6M7.5 9v3.6M11.5 9v3.6M14.5 9v3.6M17.5 9v3.6M20 9v3.6" stroke-width="1.4"/>
  </svg>
`;

export const ICON_ZOOM_1TO1 = `
  <svg viewBox="0 0 24 16" width="20" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1" y="1.5" width="22" height="13" rx="1.4"/>
    <path d="M8.3 1.5v13M15.7 1.5v13"/>
    <rect x="6.4" y="1.5" width="3.8" height="8" rx="0.7" fill="currentColor"/>
    <rect x="13.8" y="1.5" width="3.8" height="8" rx="0.7" fill="currentColor"/>
  </svg>
`;

function bindJukebox(dialog, opener, midi, controller, notify, i18n) {
  const list = dialog.querySelector(".jukebox-list");
  const filters = dialog.querySelector(".jukebox-filters");
  const packBtn = dialog.querySelector("#stage-pack-import-btn");
  const packInput = dialog.querySelector("#stage-pack-import-input");
  const packStore = createPackStore();
  let catalog = buildRepertoireCatalog();
  let activeFilter = "featured";
  let expanded;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  const trackName = (key, fallback) => (i18n ? i18n.demoTitle(key, fallback) : fallback);
  const styleText = (id, fallback) => (i18n ? i18n.styleLabel(id, fallback) : (id === "virtuoso" ? "炫技" : fallback));
  const reasonText = reason => (i18n ? i18n.demoReason(reason) : reason);

  function applyCatalog(packs) {
    catalog = buildRepertoireCatalog(packs);
    midi.setExternalCatalog(catalog);
  }

  const ready = packStore.loadPacks().then(applyCatalog).catch(() => {});

  function button(className, text, action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    btn.textContent = text;
    btn.addEventListener("click", action);
    return btn;
  }

  function updatePlay(btn) {
    const active = btn.dataset.demoKey === midi.demoPlayingKey;
    btn.classList.toggle("is-playing", active);
    btn.dataset.badge = active ? t("stopBadge") : t("playBadge");
    btn.setAttribute("aria-label", `${active ? t("stopVerb") : t("playVerb")} ${btn.textContent}, ${btn.dataset.detail}`);
  }

  function playButton(key, detail, className) {
    const demo = catalog.performances[key];
    const btn = button(className, trackName(key, demo.name), () => {
      controller.unlock();
      if (midi.demoPlayingKey === key) {
        midi.stopDemo();
      } else {
        midi.playDemo(key);
        dialog.close();
      }
    });
    btn.dataset.demoKey = key;
    btn.dataset.detail = detail;
    updatePlay(btn);
    return btn;
  }
  midi.on("demoState", () => list.querySelectorAll("[data-demo-key]").forEach(updatePlay));

  function collapse() {
    if (!expanded) return;
    expanded.setAttribute("aria-expanded", "false");
    expanded.removeAttribute("aria-controls");
    list.querySelector(".jukebox-similar")?.remove();
    expanded = null;
  }

  function togglePanel(toggle, key) {
    const closing = expanded === toggle;
    collapse();
    if (closing) return;
    expanded = toggle;
    const panel = document.createElement("section");
    panel.id = "jukebox-similar";
    panel.className = "jukebox-similar";
    panel.setAttribute("aria-labelledby", "jukebox-pivot");
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-controls", panel.id);
    toggle.after(panel);
    const history = [];

    function showPivot(pivot, count = 4) {
      const heading = document.createElement("h4");
      heading.id = "jukebox-pivot";
      heading.tabIndex = -1;
      const fullTitle = trackName(pivot, catalog.performances[pivot].name);
      const title = fullTitle.split(" · ").at(-1).replaceAll("《", "〈").replaceAll("》", "〉");
      heading.textContent = t("similarHeading", { title });
      panel.replaceChildren(heading);
      if (history.length) {
        panel.append(button("jukebox-back", t("similarBack"), () => {
          const previous = history.pop();
          showPivot(previous.pivot, previous.count);
        }));
      }
      let shown = 0;
      function appendBatch(limit) {
        const { items, hasMore } = catalog.getSimilar(pivot, { offset: shown, limit });
        for (const item of items) {
          const row = document.createElement("div");
          row.className = "jukebox-sim-row";
          const itemTitle = trackName(item.key, item.demo.name);
          const next = button("jukebox-sim-pivot", t("similarNext"), () => {
            history.push({ pivot, count: shown });
            showPivot(item.key);
          });
          next.dataset.similarPivot = item.key;
          next.setAttribute("aria-label", t("similarPivotAria", { name: itemTitle }));
          const play = playButton(item.key, reasonText(item.reason), "jukebox-sim-play");
          row.append(play, next);
          panel.append(row);
          if (shown && item === items[0]) play.focus();
        }
        shown += items.length;
        if (hasMore && shown < 12) {
          const more = button("jukebox-more", t("similarMore"), () => {
            more.remove();
            appendBatch(4);
          });
          more.dataset.similarMore = "";
          panel.append(more);
        }
      }
      appendBatch(count);
      heading.focus({ preventScroll: true });
      (history.length ? panel : toggle).scrollIntoView({ block: "start" });
    }
    showPivot(key);
  }

  function renderFilters() {
    filters.replaceChildren();
    for (const [id, label] of Object.entries(catalog.styles)) {
      const filter = button("jukebox-filter", styleText(id, label), () => selectFilter(id));
      filter.dataset.filter = id;
      filters.append(filter);
    }
  }

  async function refreshCatalog(nextFilter = activeFilter) {
    const packs = await packStore.loadPacks();
    applyCatalog(packs);
    if (!dialog.open) return;
    renderFilters();
    const target = Object.hasOwn(catalog.styles, nextFilter) ? nextFilter : "featured";
    selectFilter(target);
  }

  function selectFilter(id) {
    activeFilter = id;
    collapse();
    list.replaceChildren();
    list.scrollTop = 0;
    for (const btn of filters.children) {
      btn.setAttribute("aria-pressed", String(btn.dataset.filter === id));
    }
    const packSummary = catalog.getPackByStyle(id);
    if (packSummary) {
      const bar = document.createElement("div");
      bar.className = "jukebox-pack-bar";
      const meta = document.createElement("span");
      const packTitle = styleText(packSummary.styleId, packSummary.packName);
      meta.textContent = t("packMeta", { name: packTitle, n: packSummary.count });
      const removeBtn = button("jukebox-pack-remove", t("packRemove"), async () => {
        if (catalog.performances[midi.demoPlayingKey]?.packId === packSummary.packId) {
          midi.stopDemo();
        }
        await packStore.deletePack(packSummary.packId);
        await refreshCatalog("featured");
        notify?.(t("toastPackRemoved", { name: packTitle }));
      });
      removeBtn.dataset.packRemove = packSummary.packId;
      bar.append(meta, removeBtn);
      list.append(bar);
    }
    const entries = catalog.listByFilter(id);
    function appendPage(offset) {
      const page = id === "all" ? entries.slice(offset, offset + 12) : entries;
      // 每行共用网格的两列，不为全量曲目额外挂载容器与徽章。
      for (const [key, demo] of page) {
        const displayName = trackName(key, demo.name);
        const detail = `${demo.composer} · ${styleText(demo.style, demo.styleLabel)}`;
        const play = playButton(key, detail, "jukebox-entry jukebox-item");
        const toggle = button("jukebox-sim-toggle", t("similarBtn"), () => togglePanel(toggle, key));
        toggle.dataset.similarToggle = key;
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", t("similarToggleAria", { name: displayName }));
        list.append(play, toggle);
        if (offset && key === page[0][0]) play.focus();
      }
      const end = offset + page.length;
      if (end < entries.length) {
        const more = button("jukebox-more", t("loadMoreTracks", { n: entries.length - end }), () => {
          more.remove();
          appendPage(end);
        });
        more.dataset.loadMore = "";
        list.append(more);
      }
    }
    appendPage(0);
  }

  packBtn?.addEventListener("click", () => packInput.click());
  packInput?.addEventListener("change", async () => {
    const files = Array.from(packInput.files || []);
    packInput.value = "";
    if (!files.length) return;
    try {
      await ready;
      const packFiles = files.filter(f => /\.(?:json|jfpack)$/i.test(f.name) || f.type === "application/json");
      const midiFiles = files.filter(f => /\.midi?$/i.test(f.name) || f.type === "audio/midi");
      let focusFilter = activeFilter;
      const summary = [];
      for (const file of packFiles) {
        const saved = await packStore.importPackFile(file);
        focusFilter = makePackStyleId(saved.packId);
        summary.push(t("toastPackCount", { name: saved.packName, n: saved.tracks.length }));
      }
      if (midiFiles.length) {
        const { pack, added } = await packStore.importMidiFilesToFavorites(midiFiles);
        focusFilter = makePackStyleId(pack.packId);
        summary.push(t("toastFavoritesAdded", { n: added }));
      }
      if (!summary.length) {
        throw new Error(t("toastPackPickHint"));
      }
      await refreshCatalog(focusFilter);
      notify?.(t("toastPackImported", { summary: summary.join(" / ") }));
    } catch (err) {
      notify?.(t("toastPackError", { msg: err.message }), "error");
    }
  });

  i18n?.subscribe(() => {
    if (!dialog.open) return;
    renderFilters();
    selectFilter(Object.hasOwn(catalog.styles, activeFilter) ? activeFilter : "featured");
  });

  opener.addEventListener("click", async () => {
    await ready;
    renderFilters();
    selectFilter("featured");
    dialog.showModal();
    filters.scrollLeft = 0;
    list.scrollTop = 0;
  });
  dialog.querySelector("#stage-jukebox-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    expanded = null;
    list.replaceChildren();
    filters.replaceChildren();
  });
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
        dialog.close();
      }
    });
  }
}

export class StageModule {
  constructor({ rootEl, midiBridge, controller, keyboardView, prefs, i18n, notify }) {
    this.root = rootEl;
    this.midi = midiBridge;
    this.controller = controller;
    this.keyboard = keyboardView;
    this.i18n = i18n;
    this.notify = notify;
    this.prefs = prefs;
    this._t = (key, params) => (this.i18n ? this.i18n.t(key, params) : key);
    this.localSessionScores = [];
    this.chord = new ChordDetector();
    this.chord.on("chord:change", detail => this._renderHarmony(detail));
    this._visualsPaused = false;
    this._stageFrame = null;
    this._chordTimer = null;
    this._staffDirty = false;
    this._captureDirty = false;
    this._nextStaffFrame = 0;
    this._nextPulse = 0;
    this._pendingPulse = null;
    this._pendingLayer = null;
    this.showStaff = true;
    this.scoreMode = false;
    // 手机竖屏窄屏默认单页 1P 保证清晰可读，横屏/平板默认双页并排 2P
    this.scoreSpread = window.innerWidth < 720 ? 1 : 2;
    this.pureFullscreen = false;

    // 迷你谱架 PDF.js 状态（严格原比例，自由缩放 + 滚动）
    this.pdfDoc = null;
    this.pdfPage = 1;
    this.pdfTotal = 0;
    this.pdfTitle = "";
    this.pdfZoom = 1.0; // 1.0 = 精准原比例适配当前视口，支持 0.6..2.8 自由缩放
    this._pdfRenderGen = 0;
    this._pdfRenderTasks = [];
    this._pdfResizeTimer = null;
    this._scoreBarCollapsed = false;
    this.gestureLockEnabled = true;
    this._pdfLoadGen = 0;

    // 实时演奏记录流（支持大谱表滚动显示 + 施坦威原样回放 + MIDI / PDF 导出）
    this.rawMidiLog = [];      // { t, type, midi?, velocity?, down? }
    this.phraseHistory = [];   // { t, notes: [{ midi, end? }] }
    this.heldNotes = new Map();
    this.clock = { ...DEFAULT_CLOCK };
    this.captureOffset = 0;
    this._isReplaying = false;

    this._pulseTimer = null;
    this._clearStaffTimer = null;
    this._dynTimer = null;

    if (window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;
    }

    this.render();
    this._bindEvents();
    this._applyPrefs(prefs.get());
    prefs.subscribe(state => this._applyPrefs(state));
    this.i18n?.subscribe(() => {
      this._rebuildScoreSelect();
      this._syncCaptureBar();
      const pauseBtn = this.root.querySelector("#stage-transport-pause");
      if (pauseBtn) pauseBtn.textContent = this._playbackState === "playing" ? this._t("transportPause") : this._t("transportResume");
    });
    this._bindMidi();
    window.addEventListener("layout:dock-resized", () => {
      if (this.scoreMode && this.pdfDoc) this._schedulePdfRender(80);
    });
    this.syncKeyboardModeUi(this.keyboard.viewMode);
  }

  _applyPrefs(state) {
    const prev = this._appliedPrefs;
    if (state.tuning !== prev?.tuning) this.controller.setTuning(state.tuning);
    if (state.space !== prev?.space) this.controller.setSpace(state.space);
    if (state.glissando !== prev?.glissando) this.keyboard.setGlissando(state.glissando);
    if (state.leverVelocity !== prev?.leverVelocity) this.keyboard.setLeverVelocity(state.leverVelocity);
    if (state.splitKey !== prev?.splitKey) this.keyboard.setSplitKey(state.splitKey);
    if (state.gestureLock !== prev?.gestureLock) this.keyboard.setGestureLock(state.gestureLock);
    this.gestureLockEnabled = state.gestureLock;
    const control = (selector, flag, label) => {
      const element = this.root.querySelector(selector);
      element.classList.toggle("is-active", flag);
      element.setAttribute("aria-pressed", String(flag));
      if (label) element.textContent = label;
    };
    control("#stage-tuning-btn", state.tuning === 442, state.tuning + " Hz");
    control("#stage-space-btn", state.space !== "dry", SPACE_OPTIONS.find(space => space.id === state.space).label);
    control("#stage-lever-btn", state.leverVelocity, state.leverVelocity ? "pp—ff" : "mf");
    control("#stage-gliss-btn", state.glissando);
    control("#stage-splitkey-btn", state.splitKey);
    control("#stage-gesture-lock", state.gestureLock);
    this.root.querySelector("#stage-velocity-hints").hidden = !state.velocityHints || !state.leverVelocity;
    this._appliedPrefs = state;
  }

  _rebuildScoreSelect() {
    const select = this.root.querySelector("#stage-score-select");
    const previous = select.value;
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = this._t("scoreSelectLabel", { n: this.localSessionScores.length });
    select.replaceChildren(placeholder);

    if (this.localSessionScores.length > 0) {
      const group = document.createElement("optgroup");
      group.label = this._t("scoreLocalGroup");
      for (const score of this.localSessionScores) {
        const option = document.createElement("option");
        option.value = score.id;
        option.textContent = score.title;
        group.append(option);
      }
      select.append(group);
      select.value = previous;
    }
  }

  syncKeyboardModeUi(mode) {
    this.root.querySelectorAll("[data-kb-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.kbMode === mode);
    });
    const anchors = this.root.querySelector("#stage-octave-anchors");
    if (anchors) anchors.hidden = mode === "dual88";
    const sustainWrap = this.root.querySelector("#stage-sustain-wrap");
    // 双排 88 键模式左侧已自带大号 Ped. 踏板，自动收起重复的悬浮踏板让谱架视野更大
    if (sustainWrap) sustainWrap.hidden = mode === "dual88";
    if (this.scoreMode && this.pdfDoc) {
      window.setTimeout(() => this._renderPdfPages(), 100);
    }
  }

  render() {
    this.root.innerHTML = `
      <div class="stage-canvas" id="stage-canvas">
        <!-- 顶栏极简 HUD：实时和弦 + 三层力度指示灯 + 全球通用乐谱符号按钮 -->
        <div class="stage-top-hud">
          <div class="stage-chord-zone">
            <div class="stage-chord-row">
              <div class="stage-chord-name tabular" id="stage-chord-name">Jellyfish</div>
              <small id="stage-velocity-hints" data-i18n="velocityHintBar" hidden>键根 pp · 中段 mf · 键尖 ff</small>
              <div class="dyn-meter" id="stage-dyn-meter" title="施坦威三层力度（pp / mf / ff）" data-i18n-title="stageDynTitle">
                <span data-dyn="pp">pp</span>
                <span data-dyn="mf">mf</span>
                <span data-dyn="ff">ff</span>
              </div>
            </div>
            <div class="stage-notes-strip tabular" id="stage-notes-strip">Steinway 88 · pp / mf / ff</div>
          </div>

          <div class="stage-quick-pills">
            <button type="button" class="jf-pill tabular" id="stage-metronome" aria-haspopup="dialog"
              data-i18n-title="metroTitle" data-i18n-aria="metroTitle">♩ 120</button>
            <!-- 试听曲库 / 自动演奏 -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-jukebox-btn" title="试听曲库" data-i18n-title="stageDemoTitle">
              <span aria-hidden="true">♫</span>
              <span id="stage-jukebox-label">Demo</span>
            </button>

            <!-- 乐谱架开关 -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-score-toggle" title="双页乐谱" data-i18n-title="stageScoreTitle">
              <svg viewBox="0 0 20 16" width="16" height="14" fill="none" stroke="currentColor" stroke-width="1.4">
                <path d="M2 2.5C5 1.8 8 2.2 10 3.6c2-1.4 5-1.8 8-1.1v10.8c-3-.7-6-.3-8 1.1-2-1.4-5-1.8-8-1.1V2.5Z"/>
                <path d="M10 3.6v10.8"/>
              </svg>
              <span>Score</span>
            </button>

            <!-- 实时大谱表开关 -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-toggle-staff" title="实时大谱表" data-i18n-title="stageStaffTitle">
              <svg viewBox="0 0 20 14" width="16" height="12" fill="none" stroke="currentColor" stroke-width="1.15">
                <path d="M1 2.5h18M1 5.5h18M1 8.5h18M1 11.5h18"/>
                <ellipse cx="10" cy="7" rx="2.4" ry="1.7" fill="currentColor"/>
              </svg>
            </button>

            <!-- 国际音高标准 440 / 442 Hz -->
            <button type="button" class="jf-pill tabular" id="stage-tuning-btn" title="标准音高 A4 = 440 / 442 Hz" data-i18n-title="stageTuningTitle">440 Hz</button>

            <!-- 声场（Dry / Salon / Hall） -->
            <button type="button" class="jf-pill is-active" id="stage-space-btn" title="声场（Dry / Salon / Hall）" data-i18n-title="stageSpaceTitle">Salon</button>

            <!-- 动态力度符号（pp—ff vs mf） -->
            <button type="button" class="jf-pill jf-pill--serif is-active" id="stage-lever-btn" title="触键力度曲线" data-i18n-title="stageLeverTitle">pp—ff</button>

            <!-- 滑奏符号（gliss.） -->
            <button type="button" class="jf-pill jf-pill--serif is-active" id="stage-gliss-btn" title="滑奏" data-i18n-title="stageGlissTitle">gliss.</button>

            <!-- 单指跨缝双键 -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-splitkey-btn" title="一指双键" data-i18n-title="stageSplitTitle">
              <svg viewBox="0 0 18 14" width="15" height="12" fill="none" stroke="currentColor" stroke-width="1.3">
                <rect x="1.5" y="1.5" width="7.5" height="11" rx="1"/>
                <rect x="9" y="1.5" width="7.5" height="11" rx="1"/>
                <circle cx="9" cy="8.5" r="2.6" fill="currentColor"/>
              </svg>
              <span class="tabular">2</span>
            </button>

            <!-- 防误触锁 -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-gesture-lock" title="防误触锁" data-i18n-title="stageTouchLockTitle">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45">
                <rect x="3.5" y="7.2" width="9" height="6.8" rx="1.8"/>
                <path d="M5.5 7.2V5.1a2.5 2.5 0 0 1 5 0v2.1"/>
              </svg>
              <span>Touch</span>
            </button>

            <!-- 纯享全屏图标 -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-pure-btn" title="纯享全屏" data-i18n-title="stagePureTitle">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45">
                <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- 中央主区 A：一笔画水母 + 实时滚动大谱表（含回放 / MIDI / PDF 导出） -->
        <div class="stage-center" id="stage-art-center">
          <div class="stage-jellyfish-wrap" id="stage-jellyfish-wrap">
            ${buildOneLineJellyfishSvg("stage-jf")}
          </div>
          <div class="stage-staff-glass" id="stage-staff-glass">
            <div class="stage-staff-mount" id="stage-staff-mount"></div>
            <div class="staff-capture-bar">
              <span class="capture-count tabular" id="stage-capture-count" data-i18n="stageNotesEmpty">0 音</span>
              <div class="capture-actions">
                <button type="button" class="jf-mini-btn" id="stage-replay-btn" title="回放" data-i18n-title="stageReplayTitle" disabled>▶</button>
                <button type="button" class="jf-mini-btn tabular" id="stage-export-midi" title="导出 MIDI" data-i18n-title="stageExportMidTitle" disabled>MID</button>
                <button type="button" class="jf-mini-btn tabular" id="stage-export-pdf" title="导出乐谱 PDF" data-i18n-title="stageExportPdfTitle" disabled>PDF</button>
                <button type="button" class="jf-mini-btn" id="stage-clear-history" title="清空记录" data-i18n-title="stageClearTitle" disabled>✕</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 中央主区 B：全屏剧场式双页 PDF 乐谱架 -->
        <div class="stage-score-stand" id="stage-score-stand" hidden>
          <div class="score-stand-pages" id="stage-score-pages">
            <div class="score-empty-hint" id="stage-score-empty">
              <p data-i18n="scoreEmptyHint">点 + PDF 打开本地乐谱</p>
              <p class="muted-note" data-i18n="scoreEmptySub">双指缩放 · 左右滑翻页 · ‹ › 单页微调</p>
            </div>
            <div class="score-canvas-pair" id="stage-score-canvas-pair" hidden>
              <div class="score-page-slot" id="stage-page-slot-1">
                <canvas id="stage-pdf-canvas-1"></canvas>
              </div>
              <div class="score-page-slot" id="stage-page-slot-2">
                <canvas id="stage-pdf-canvas-2"></canvas>
              </div>
            </div>
          </div>

          <button type="button" class="score-bar-restore" id="stage-score-bar-restore" hidden title="展开工具栏" data-i18n-title="scoreBarRestore">
            <span>Score ▴</span>
          </button>

          <div class="score-stand-bar" id="stage-score-bar">
            <div class="score-stand-left">
              <select id="stage-score-select" class="field-input field-input--xs score-select"></select>
              <button type="button" class="jf-chip" id="stage-score-local-btn" title="打开本地 PDF" data-i18n-title="scoreOpenPdf">+ PDF</button>
              <input type="file" id="stage-score-file-input" accept="application/pdf,.pdf" multiple hidden />
            </div>

            <div class="score-stand-mid">
              <button type="button" class="jf-chip" id="stage-pdf-prev" title="上一页" data-i18n-title="scorePrevPage" aria-label="上一页" data-i18n-aria="scorePrevPage">‹</button>
              <span class="score-page-readout tabular" id="stage-pdf-page-readout">—</span>
              <button type="button" class="jf-chip" id="stage-pdf-next" title="下一页" data-i18n-title="scoreNextPage" aria-label="下一页" data-i18n-aria="scoreNextPage">›</button>

              <div class="score-zoom-cluster" title="缩放乐谱" data-i18n-title="scoreZoom">
                <button type="button" class="jf-chip" id="stage-pdf-zoom-out" aria-label="缩小" data-i18n-aria="dockZoomOut">−</button>
                <button type="button" class="jf-chip tabular" id="stage-pdf-zoom-reset" title="适合页面" data-i18n-title="scoreZoomReset">100%</button>
                <button type="button" class="jf-chip" id="stage-pdf-zoom-in" aria-label="放大" data-i18n-aria="dockZoomIn">+</button>
              </div>
            </div>

            <div class="score-stand-right">
              <div class="mode-seg mode-seg--xs" role="group" aria-label="Page spread">
                <button type="button" class="mode-seg__btn" data-spread="1" title="单页" data-i18n-title="scoreSpread1">1P</button>
                <button type="button" class="mode-seg__btn is-active" data-spread="2" title="双页" data-i18n-title="scoreSpread2">2P</button>
              </div>
              <div class="mode-seg mode-seg--xs" role="group" aria-label="Keyboard layout">
                <button type="button" class="mode-seg__btn" data-kb-mode="dual88" title="双排 88 键" data-i18n-title="dockModeDual">88</button>
                <button type="button" class="mode-seg__btn is-active" data-kb-mode="zoom" title="等比大键" data-i18n-title="dockModeZoom">1:1</button>
              </div>
              <button type="button" class="jf-chip" id="stage-score-bar-collapse" title="收起工具栏" data-i18n-title="scoreBarCollapse">▾</button>
              <button type="button" class="jf-chip" id="stage-score-close" title="关闭乐谱" data-i18n-title="scoreClose">✕</button>
            </div>
          </div>

        </div>

        <!-- 音乐会级试听曲库 & 本地 MIDI 自动演奏浮窗 -->
        <dialog class="studio-dialog jukebox-dialog" id="stage-jukebox-dialog" closedby="any" aria-labelledby="stage-jukebox-title">
          <div class="dialog-form">
            <div class="dialog-head">
              <h3 id="stage-jukebox-title" data-i18n="jukeboxTitle">试听曲库</h3>
              <div class="jukebox-head-actions">
                <button type="button" class="btn btn-subtle btn-xs" id="stage-pack-import-btn" data-i18n="jukeboxImportPack" title="导入 .jfpack.json 曲库包或收藏 .mid" data-i18n-title="jukeboxImportPackTitle">+ 曲库包</button>
                <input type="file" id="stage-pack-import-input" accept=".json,.jfpack,.mid,.midi,application/json,audio/midi" multiple hidden />
                <button type="button" class="btn btn-subtle btn-xs" id="stage-midi-load-btn" data-i18n="jukeboxImportMidi" title="打开本地 .mid 即时试听" data-i18n-title="jukeboxImportMidiTitle">+ MIDI</button>
                <input type="file" id="stage-midi-file-input" accept=".mid,.midi,audio/midi" hidden />
                <button type="button" class="icon-close" id="stage-jukebox-close" aria-label="关闭" data-i18n-aria="close">×</button>
              </div>
            </div>
            <div id="stage-transport-controls" hidden>
              <button type="button" class="btn btn-subtle btn-xs" id="stage-transport-pause">暂停</button>
              <label data-i18n-label="transportSeek">进度 <input id="stage-transport-seek" type="range" min="0" max="0" step="1" value="0"></label>
              <label data-i18n-label="transportTempo">速度 <select id="stage-transport-tempo">
                <option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option>
                <option value="1.25">1.25×</option><option value="1.5">1.5×</option>
              </select></label>
            </div>
            <div class="jukebox-filters" role="group" aria-label="按流派筛选" data-i18n-aria="jukeboxFiltersAria"></div>
            <div class="jukebox-list" id="stage-jukebox-list"></div>
          </div>
        </dialog>

        <!-- 底部 HUD -->
        <div class="stage-bottom-hud">
          <div class="sustain-cluster" id="stage-sustain-wrap">
            <button type="button" class="sustain-pedal-btn" id="stage-sustain-btn" aria-label="延音踏板" data-i18n-aria="pedalAria">
              <span class="sustain-dot"></span>
              <span class="ped-glyph">Ped.</span>
            </button>
            <button type="button" class="sustain-lock-btn" id="stage-sustain-lock" title="锁定踏板" data-i18n-title="pedalLockTitle">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5">
                <rect x="3.5" y="7.2" width="9" height="6.8" rx="1.8"/>
                <path d="M5.5 7.2V5.1a2.5 2.5 0 0 1 5 0v2.1"/>
              </svg>
            </button>
          </div>

          <div class="stage-right-hud">
            <div class="stage-anchor-cluster" id="stage-octave-anchors">
              <button type="button" class="jf-chip tabular" data-anchor-midi="48">C3</button>
              <button type="button" class="jf-chip is-accent tabular" data-anchor-midi="60">C4</button>
              <button type="button" class="jf-chip tabular" data-anchor-midi="72">C5</button>
            </div>

            <div class="mode-seg" role="group" aria-label="Keyboard layout mode">
              <button type="button" class="mode-seg__btn" data-kb-mode="dual88" title="双排 88 键" data-i18n-title="dockModeDual">
                ${ICON_DUAL_88}
                <span class="tabular">88</span>
              </button>
              <button type="button" class="mode-seg__btn is-active" data-kb-mode="zoom" title="等比大键" data-i18n-title="dockModeZoom">
                ${ICON_ZOOM_1TO1}
                <span class="tabular">1:1</span>
              </button>
            </div>

            <button type="button" class="jf-chip jf-chip--icon" id="stage-halfscreen-btn" title="半屏键盘" data-i18n-title="stageHalfTitle">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3"/>
              </svg>
              <span class="tabular">½</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this._rebuildScoreSelect();
    this._renderHistoryStaff();
    this.root.querySelectorAll("[data-spread]").forEach((x) =>
      x.classList.toggle("is-active", Number(x.dataset.spread) === this.scoreSpread)
    );
  }

  _bindEvents() {
    bindMetronome(this.root.querySelector("#stage-metronome"), this.controller, this.clock, this._t, () => {
      this._staffDirty = true;
      this._queueStageFrame();
    });
    const jukeDlg = this.root.querySelector("#stage-jukebox-dialog");
    const jukeBtn = this.root.querySelector("#stage-jukebox-btn");
    const jukeLabel = this.root.querySelector("#stage-jukebox-label");
    bindJukebox(jukeDlg, jukeBtn, this.midi, this.controller, this.notify, this.i18n);

    const midiLoadBtn = this.root.querySelector("#stage-midi-load-btn");
    const midiFileInput = this.root.querySelector("#stage-midi-file-input");
    midiLoadBtn.addEventListener("click", () => midiFileInput.click());
    midiFileInput.addEventListener("change", async () => {
      const f = midiFileInput.files?.[0];
      midiFileInput.value = "";
      if (!f) return;
      try {
        this.controller.unlock();
        const buf = await f.arrayBuffer();
        const parsed = parseMidiArrayBuffer(buf);
        jukeDlg.close();
        this.midi.playParsedMidi(parsed, f.name.replace(/\.midi?$/i, ""));
      } catch (err) {
        this.notify?.(this._t("toastMidiError", { msg: err.message }), "error");
      }
    });

    this.midi.on("demoState", ({ playing }) => {
      jukeBtn.classList.toggle("is-active", playing);
      if (jukeLabel) jukeLabel.textContent = playing ? this._t("playingLabel") : this._t("demoLabel");
    });

    const transportControls = this.root.querySelector("#stage-transport-controls");
    const transportPause = this.root.querySelector("#stage-transport-pause");
    const transportSeek = this.root.querySelector("#stage-transport-seek");
    const transportTempo = this.root.querySelector("#stage-transport-tempo");
    let playbackState = "stopped";
    this._playbackState = playbackState;
    let seeking = false;
    transportPause.addEventListener("click", () => {
      if (playbackState === "playing") this.midi.pausePlayback();
      else if (playbackState === "paused") this.midi.resumePlayback();
      transportPause.blur();
    });
    transportSeek.addEventListener("input", () => { seeking = true; });
    transportSeek.addEventListener("change", () => {
      seeking = false;
      this.midi.seekPlayback(Number(transportSeek.value));
      transportSeek.blur();
    });
    transportSeek.addEventListener("blur", () => { seeking = false; });
    transportTempo.addEventListener("change", () => {
      this.midi.setPlaybackTempo(Number(transportTempo.value));
      transportTempo.blur();
    });
    this.midi.on("transport:state", ({ state, source, durationMs, positionMs, tempo }) => {
      playbackState = state;
      this._playbackState = state;
      const playing = state === "playing";
      this._isReplaying = source === "replay" && playing;
      const replayBtn = this.root.querySelector("#stage-replay-btn");
      replayBtn.textContent = this._isReplaying ? "■" : "▶";
      replayBtn.classList.toggle("is-active", this._isReplaying);
      this._syncCaptureBar();
      transportControls.hidden = !playing && state !== "paused";
      transportPause.textContent = playing ? this._t("transportPause") : this._t("transportResume");
      transportSeek.max = String(Math.round(durationMs));
      transportSeek.value = String(Math.round(positionMs));
      transportTempo.value = String(tempo);
    });
    this.midi.on("transport:progress", ({ positionMs }) => {
      if (!seeking) transportSeek.value = String(Math.round(positionMs));
    });

    const staffToggle = this.root.querySelector("#stage-toggle-staff");
    const staffGlass = this.root.querySelector("#stage-staff-glass");
    staffToggle.addEventListener("click", () => {
      if (this.scoreMode) this._setScoreMode(false);
      this.showStaff = !this.showStaff;
      if (this.showStaff) this._queueStageFrame();
      staffToggle.classList.toggle("is-active", this.showStaff);
      staffGlass.classList.toggle("is-hidden", !this.showStaff);
    });

    // 迷你双页乐谱架开关
    const scoreToggle = this.root.querySelector("#stage-score-toggle");
    scoreToggle.addEventListener("click", () => this._setScoreMode(!this.scoreMode));
    this.root.querySelector("#stage-score-close").addEventListener("click", () => this._setScoreMode(false));

    const scoreSel = this.root.querySelector("#stage-score-select");
    scoreSel.addEventListener("change", () => {
      const score = this.localSessionScores.find((item) => item.id === scoreSel.value);
      if (score) this._openLocalPdf(score.file, score.title);
    });

    const localBtn = this.root.querySelector("#stage-score-local-btn");
    const fileInput = this.root.querySelector("#stage-score-file-input");
    localBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const files = Array.from(fileInput.files || []).filter((f) =>
        f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf"
      );
      fileInput.value = "";
      if (files.length === 0) return;

      const addedLocal = [];
      for (const f of files) {
        const lid = `loc-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
        const cleanTitle = f.name.replace(/\.pdf$/i, "").replace(/^IMSLP\d+[-_]?(?:PMLP\d+[-_]?)?/i, "").replace(/[_=]+/g, " ").trim();
        const item = { id: lid, title: cleanTitle || f.name, file: f };
        this.localSessionScores.unshift(item);
        addedLocal.push(item);
      }
      this._rebuildScoreSelect();
      const firstLocal = addedLocal[0];
      scoreSel.value = firstLocal.id;
      await this._openLocalPdf(firstLocal.file, firstLocal.title);
    });

    // 单页/双页切换与翻页
    this.root.querySelectorAll("[data-spread]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.scoreSpread = Number(btn.dataset.spread) === 1 ? 1 : 2;
        this.root.querySelectorAll("[data-spread]").forEach((x) =>
          x.classList.toggle("is-active", Number(x.dataset.spread) === this.scoreSpread)
        );
        this._renderPdfPages();
      });
    });

    // 顶栏 ‹ › 按键精准翻 1 页（方便对齐封面页或单页微调）；PDF 谱面左右滑动翻 2 页
    this.root.querySelector("#stage-pdf-prev").addEventListener("click", () => this._turnPageBy(-1));
    this.root.querySelector("#stage-pdf-next").addEventListener("click", () => this._turnPageBy(1));

    // PDF 自由缩放控制（− / 100% 重置 / + + 滚轮缩放 + iPad 双指捏合缩放 + 单指左右滑翻 2 页）
    const applyPdfZoom = (nextZoom) => {
      this.pdfZoom = Math.max(0.6, Math.min(2.8, Math.round(nextZoom * 20) / 20));
      const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
      if (resetBtn) resetBtn.textContent = `${Math.round(this.pdfZoom * 100)}%`;
      this._renderPdfPages();
    };
    this.root.querySelector("#stage-pdf-zoom-out").addEventListener("click", () => applyPdfZoom(this.pdfZoom - 0.2));
    this.root.querySelector("#stage-pdf-zoom-in").addEventListener("click", () => applyPdfZoom(this.pdfZoom + 0.2));
    this.root.querySelector("#stage-pdf-zoom-reset").addEventListener("click", () => applyPdfZoom(1.0));

    const pagesViewport = this.root.querySelector("#stage-score-pages");
    pagesViewport.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        applyPdfZoom(this.pdfZoom + (e.deltaY < 0 ? 0.15 : -0.15));
      },
      { passive: false }
    );

    // 触控手势：双指捏合自由缩放 + 单指左右滑动翻 2 页 + 点击 PDF 左右空白翻 2 页
    let pinchStartDist = 0;
    let pinchStartZoom = 1.0;
    let swipeStart = null;
    let lastGestureAt = 0;

    pagesViewport.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 2) {
          swipeStart = null;
          pinchStartDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          pinchStartZoom = this.pdfZoom;
        } else if (e.touches.length === 1 && this.pdfDoc) {
          const t = e.touches[0];
          const maxScrollX = Math.max(0, pagesViewport.scrollWidth - pagesViewport.clientWidth);
          swipeStart = {
            x: t.clientX,
            y: t.clientY,
            t: performance.now(),
            atLeftEdge: pagesViewport.scrollLeft <= 4,
            atRightEdge: maxScrollX <= 4 || pagesViewport.scrollLeft >= maxScrollX - 4,
          };
        }
      },
      { passive: true }
    );
    pagesViewport.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && pinchStartDist > 10) {
          swipeStart = null;
          e.preventDefault();
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          const ratio = dist / pinchStartDist;
          this.pdfZoom = Math.max(0.6, Math.min(2.8, pinchStartZoom * ratio));
          const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
          if (resetBtn) resetBtn.textContent = `${Math.round(this.pdfZoom * 100)}%`;
        }
      },
      { passive: false }
    );
    pagesViewport.addEventListener("touchend", (e) => {
      if (pinchStartDist > 0) {
        pinchStartDist = 0;
        swipeStart = null;
        lastGestureAt = performance.now();
        this._renderPdfPages();
        return;
      }
      if (swipeStart && e.changedTouches.length === 1 && this.pdfDoc) {
        const t = e.changedTouches[0];
        const dx = t.clientX - swipeStart.x;
        const dy = t.clientY - swipeStart.y;
        const dt = performance.now() - swipeStart.t;
        const isHorizontal = Math.abs(dx) >= 58 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 700;
        if (isHorizontal) {
          if (dx < 0 && (this.pdfZoom <= 1.05 || swipeStart.atRightEdge)) {
            lastGestureAt = performance.now();
            this._turnPageBy(2);
          } else if (dx > 0 && (this.pdfZoom <= 1.05 || swipeStart.atLeftEdge)) {
            lastGestureAt = performance.now();
            this._turnPageBy(-2);
          }
        }
        swipeStart = null;
      }
    });

    // 点击 PDF 页面之外的左右空白区：与左右滑动一致翻 2 页
    pagesViewport.addEventListener("click", (e) => {
      if (!this.pdfDoc) return;
      if (performance.now() - lastGestureAt < 320) return;
      if (e.target.closest?.("canvas, button, select, input")) return;
      const rect = pagesViewport.getBoundingClientRect();
      if (!rect.width) return;
      const isRightHalf = e.clientX >= rect.left + rect.width / 2;
      this._turnPageBy(isRightHalf ? 2 : -2);
    });

    // 乐谱浮条收折/展开（收折后 100% 无遮挡看谱）
    const scoreBar = this.root.querySelector("#stage-score-bar");
    const restoreBtn = this.root.querySelector("#stage-score-bar-restore");
    this.root.querySelector("#stage-score-bar-collapse").addEventListener("click", () => {
      this._scoreBarCollapsed = true;
      scoreBar.hidden = true;
      restoreBtn.hidden = false;
      this._schedulePdfRender(30);
    });
    restoreBtn.addEventListener("click", () => {
      this._scoreBarCollapsed = false;
      scoreBar.hidden = false;
      restoreBtn.hidden = true;
      this._schedulePdfRender(30);
    });

    // 实时五线谱演奏流：回放 / 导出 MIDI / 导出 PDF / 清空
    this.root.querySelector("#stage-replay-btn").addEventListener("click", () => this._toggleReplay());
    this.root.querySelector("#stage-export-midi").addEventListener("click", () => {
      try {
        const fn = exportMidiFile(this.rawMidiLog, "Jellyfish Studio Live", this.clock);
        this.notify?.(this._t("toastExportMid", { fn }));
      } catch (err) {
        this.notify?.(err.message, "error");
      }
    });
    this.root.querySelector("#stage-export-pdf").addEventListener("click", async () => {
      const btn = this.root.querySelector("#stage-export-pdf");
      btn.disabled = true;
      try {
        const score = transcribe(this.phraseHistory, this.clock, this.captureOffset);
        const fn = await exportScorePdfFile(score.events, {
          tuningA4: this.controller.tuningA4, bpm: this.clock.bpm,
          keySig: score.keySig, signature: score.signature,
        });
        this.notify?.(this._t("toastExportPdf", { fn }));
      } catch (err) {
        this.notify?.(this._t("toastExportPdfError", { msg: err.message }), "error");
      } finally {
        btn.disabled = this.phraseHistory.length === 0;
      }
    });
    this.root.querySelector("#stage-clear-history").addEventListener("click", () => this._clearCapture());

    const bind = (selector, run) => this.root.querySelector(selector).addEventListener("click", run);
    bind("#stage-tuning-btn", () => {
      const next = this.prefs.get().tuning === 440 ? 442 : 440;
      this.prefs.set({ tuning: next });
      this.notify?.("A4 = " + next + " Hz");
    });
    bind("#stage-space-btn", () => {
      const index = SPACE_OPTIONS.findIndex(space => space.id === this.prefs.get().space);
      this.prefs.set({ space: SPACE_OPTIONS[(index + 1) % SPACE_OPTIONS.length].id });
    });
    for (const [selector, key] of [
      ["#stage-lever-btn", "leverVelocity"], ["#stage-gliss-btn", "glissando"],
      ["#stage-splitkey-btn", "splitKey"], ["#stage-gesture-lock", "gestureLock"],
    ]) bind(selector, () => this.prefs.set({ [key]: !this.prefs.get()[key] }));

    // 纯享全屏
    const pureBtn = this.root.querySelector("#stage-pure-btn");
    pureBtn.addEventListener("click", () => {
      this.pureFullscreen = !this.pureFullscreen;
      document.body.classList.toggle("is-pure-stage", this.pureFullscreen);
      pureBtn.classList.toggle("is-active", this.pureFullscreen);
      window.setTimeout(() => {
        this.keyboard.applyLayout({ preserveCenter: true, save: false });
        if (this.scoreMode && this.pdfDoc) this._renderPdfPages();
      }, 60);
    });

    // 在演奏台区域受手势锁开关控制，拦截 Safari 多指手势（放行 PDF 谱架内的自由双指缩放）
    const stageCanvas = this.root.querySelector("#stage-canvas");
    const blockStageGesture = (e) => {
      if (!this.gestureLockEnabled) return;
      if (e.target.closest?.("#stage-score-pages")) return;
      e.preventDefault();
    };
    stageCanvas.addEventListener("gesturestart", blockStageGesture, { passive: false });
    stageCanvas.addEventListener("gesturechange", blockStageGesture, { passive: false });
    stageCanvas.addEventListener("gestureend", blockStageGesture, { passive: false });

    // 悬浮花体 Ped. 延音踏板
    const sustainBtn = this.root.querySelector("#stage-sustain-btn");
    const sustainLock = this.root.querySelector("#stage-sustain-lock");
    sustainBtn.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    sustainBtn.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
    this.pedalPointers = new Map();
    // Sample travel outside pointer handlers, including when the floating pedal reappears.
    let pedalTravel = 1;
    new ResizeObserver(([entry]) => {
      if (entry.borderBoxSize[0].blockSize) pedalTravel = entry.borderBoxSize[0].blockSize;
    }).observe(sustainBtn, { box: "border-box" });
    sustainBtn.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      const source = `touch:${e.pointerId}`;
      if (this.pedalPointers.has(e.pointerId)) this.controller.setPedal(0, source);
      this.pedalPointers.set(e.pointerId, this._appliedPrefs.keyStyle === "concert" ? e.clientY : null);
      try {
        sustainBtn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events have no native pointer to capture.
      }
      this.controller.setPedal(1, source);
    });
    sustainBtn.addEventListener("pointermove", (e) => {
      const origin = this.pedalPointers.get(e.pointerId);
      if (origin == null) return;
      this.controller.setPedal(1 + (e.clientY - origin) / pedalTravel, `touch:${e.pointerId}`);
    });
    const endPedal = (e) => {
      if (e.type === "lostpointercapture" && e.target !== sustainBtn) return;
      this.releasePedalPointer(e.pointerId);
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      sustainBtn.addEventListener(type, endPedal);
    }
    sustainLock.addEventListener("click", () => {
      this.controller.setPedal(Number(!this.controller.pedalLocked), "ui-lock");
    });

    // 音区快捷锚点
    this.root.querySelectorAll("[data-anchor-midi]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.keyboard.centerOnMidi(Number(btn.dataset.anchorMidi), true);
      });
    });

    // 双排 88 键 / 单排 1:1 切换
    this.root.querySelectorAll("[data-kb-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.keyboard.setViewMode(btn.dataset.kbMode);
        this.syncKeyboardModeUi(btn.dataset.kbMode);
      });
    });

    // 半屏大键快捷
    const halfBtn = this.root.querySelector("#stage-halfscreen-btn");
    halfBtn.addEventListener("click", () => {
      const nextRatio = this.keyboard.zoomRatio > 0.85 ? 0.48 : 1.0;
      this.keyboard.applyZoom(nextRatio, { preserveCenter: true, save: true });
      const slider = document.getElementById("dock-zoom-slider");
      if (slider) slider.value = String(Math.round(nextRatio * 100));
      halfBtn.classList.toggle("is-active", nextRatio > 0.85);
      if (this.scoreMode && this.pdfDoc) {
        window.setTimeout(() => this._renderPdfPages(), 90);
      }
    });

  }

  _setScoreMode(flag) {
    this.scoreMode = Boolean(flag);
    document.body.classList.toggle("is-score-theater", this.scoreMode);
    this.root.querySelector("#stage-score-toggle")?.classList.toggle("is-active", this.scoreMode);
    this.root.querySelector("#stage-art-center").hidden = this.scoreMode;
    this.root.querySelector("#stage-score-stand").hidden = !this.scoreMode;
    if (!this.scoreMode) this._queueStageFrame();

    // 切换后立即让键盘和 CSS 变量刷新高度，确保乐谱精确占满琴键上方 100% 空间
    window.setTimeout(() => {
      this.keyboard.applyLayout({ preserveCenter: true, save: false });
      if (this.scoreMode && this.pdfDoc) this._schedulePdfRender(30);
    }, 50);
  }

  _schedulePdfRender(delayMs = 50) {
    if (this._visualsPaused) return;
    window.clearTimeout(this._pdfResizeTimer);
    this._pdfResizeTimer = window.setTimeout(() => {
      this._renderPdfPages();
    }, delayMs);
  }

  async _openLocalPdf(file, title = "") {
    if (!window.pdfjsLib) {
      this.notify?.(this._t("toastPdfEngineMissing"), "error");
      return;
    }
    // Pass bytes instead of keeping a Blob URL alive for each library entry.
    const generation = ++this._pdfLoadGen;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      if (generation !== this._pdfLoadGen) return;
      const loadingTask = window.pdfjsLib.getDocument({ data, isEvalSupported: false });
      const doc = await loadingTask.promise;
      if (generation !== this._pdfLoadGen) {
        await doc.destroy();
        return;
      }
      const oldDoc = this.pdfDoc;
      ++this._pdfRenderGen;
      for (const task of this._pdfRenderTasks) task.cancel();
      this._pdfRenderTasks = [];
      this.pdfDoc = doc;
      if (oldDoc) oldDoc.destroy().catch(() => {});
      this.pdfTotal = doc.numPages;
      this.pdfPage = 1;
      this.pdfZoom = 1.0;
      const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
      if (resetBtn) resetBtn.textContent = "100%";
      this.pdfTitle = title;
      this.root.querySelector("#stage-score-empty").hidden = true;
      this.root.querySelector("#stage-score-canvas-pair").hidden = false;
      await this._renderPdfPages();
    } catch (err) {
      if (generation === this._pdfLoadGen) this.notify?.(this._t("toastPdfError", { msg: err.message }), "error");
    }
  }

  _turnPageBy(pageDelta) {
    if (!this.pdfDoc) return;
    const next = Math.max(1, Math.min(this.pdfTotal, this.pdfPage + pageDelta));
    if (next !== this.pdfPage) {
      this.pdfPage = next;
      const vp = this.root.querySelector("#stage-score-pages");
      if (vp) {
        vp.scrollTop = 0;
        vp.scrollLeft = 0;
      }
      this._renderPdfPages();
    }
  }

  async _renderSingleCanvas(pageNum, canvas, baseFitW, baseFitH, gen) {
    let page;
    try {
      page = await this.pdfDoc.getPage(pageNum);
    } catch (err) {
      if (gen !== this._pdfRenderGen) return;
      throw err;
    }
    if (gen !== this._pdfRenderGen) return;

    const baseVp = page.getViewport({ scale: 1 });
    // 100% 基准严格按原比例铺满可用空间，再乘以用户自由缩放倍数 pdfZoom，绝不拉伸变形
    const fitScale = Math.min(baseFitW / baseVp.width, baseFitH / baseVp.height);
    const cssScale = Math.max(0.25, Math.min(4.5, fitScale * this.pdfZoom));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const renderVp = page.getViewport({ scale: cssScale * dpr });

    const cssW = Math.round(baseVp.width * cssScale);
    const cssH = Math.round(baseVp.height * cssScale);

    canvas.width = Math.max(1, Math.floor(renderVp.width));
    canvas.height = Math.max(1, Math.floor(renderVp.height));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    const task = page.render({ canvasContext: ctx, viewport: renderVp });
    this._pdfRenderTasks.push(task);
    try {
      await task.promise;
    } catch (err) {
      if (gen === this._pdfRenderGen && err?.name !== "RenderingCancelledException") {
        throw err;
      }
    }
  }

  async _renderPdfPages() {
    if (!this.pdfDoc) return;
    const host = this.root.querySelector("#stage-score-pages");
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return;

    // 取消未完成的旧渲染任务，确保每次缩放/翻页/调整键盘尺寸 100% 即刻生效不被吞掉
    this._pdfRenderGen += 1;
    const gen = this._pdfRenderGen;
    for (const t of this._pdfRenderTasks) {
      try {
        t.cancel();
      } catch {
        // ignore
      }
    }
    this._pdfRenderTasks = [];

    const slot2 = this.root.querySelector("#stage-page-slot-2");
    const c1 = this.root.querySelector("#stage-pdf-canvas-1");
    const c2 = this.root.querySelector("#stage-pdf-canvas-2");
    const readout = this.root.querySelector("#stage-pdf-page-readout");
    const pair = this.root.querySelector("#stage-score-canvas-pair");

    const showSecond = this.scoreSpread === 2 && this.pdfPage + 1 <= this.pdfTotal;
    slot2.hidden = !showSecond;

    const availH = Math.max(100, rect.height - 10);
    const availW = showSecond ? Math.max(120, (rect.width - 20) / 2) : Math.max(160, rect.width - 12);

    await this._renderSingleCanvas(this.pdfPage, c1, availW, availH, gen);
    if (gen !== this._pdfRenderGen) return;
    if (showSecond) {
      await this._renderSingleCanvas(this.pdfPage + 1, c2, availW, availH, gen);
      if (gen !== this._pdfRenderGen) return;
    }

    pair.classList.toggle("is-zoomed", this.pdfZoom > 1.02);

    if (readout) {
      readout.textContent = showSecond
        ? `P.${this.pdfPage}–${this.pdfPage + 1} / ${this.pdfTotal}`
        : `P.${this.pdfPage} / ${this.pdfTotal}`;
    }
  }

  _recordPlayedNoteOn(midi, velocity, now) {
    if (this._isReplaying) return;
    this.rawMidiLog.push({ t: now, type: "noteon", midi, velocity });
    if (this.rawMidiLog.length > 4000) this.rawMidiLog.shift();

    // Preserve distinct fast subdivisions while allowing a rolled attack at lower tempi.
    if (!this.phraseHistory.length) this.captureOffset = this.controller.measureOffset(now);
    const noteObj = { midi };
    this.heldNotes.set(midi, noteObj);
    const last = this.phraseHistory[this.phraseHistory.length - 1];
    const chordWindow = Math.min(80, 7500 / this.clock.bpm);
    if (last && now - last.t <= chordWindow && !last.notes.some((n) => n.midi === midi)) {
      last.notes.push(noteObj);
      last.notes.sort((a, b) => a.midi - b.midi);
    } else {
      this.phraseHistory.push({ t: now, notes: [noteObj] });
      if (this.phraseHistory.length > 400) {
        const removed = this.phraseHistory.shift();
        this.captureOffset += this.phraseHistory[0].t - removed.t;
      }
    }
    this._captureDirty = true;
    this._staffDirty = true;
  }

  _recordPlayedNoteOff(midi, time) {
    if (this._isReplaying || this.rawMidiLog.length === 0) return;
    this.rawMidiLog.push({ t: time, type: "noteoff", midi });
    const note = this.heldNotes.get(midi);
    if (note) {
      note.end = time;
      this.heldNotes.delete(midi);
      this._staffDirty = true;
    }
  }

  _recordPedal(down, time) {
    if (this._isReplaying || this.rawMidiLog.length === 0) return;
    this.rawMidiLog.push({ t: time, type: "pedal", down: Boolean(down) });
  }

  _syncCaptureBar() {
    const cntEl = this.root.querySelector("#stage-capture-count");
    const has = this.phraseHistory.length > 0;
    if (cntEl) {
      const noteSum = this.phraseHistory.reduce((acc, ev) => acc + ev.notes.length, 0);
      cntEl.textContent = has
        ? this._t("stageNotesCount", { groups: this.phraseHistory.length, notes: noteSum })
        : this._t("stageNotesEmpty");
    }
    const replayBtn = this.root.querySelector("#stage-replay-btn");
    const midBtn = this.root.querySelector("#stage-export-midi");
    const pdfBtn = this.root.querySelector("#stage-export-pdf");
    const clrBtn = this.root.querySelector("#stage-clear-history");
    if (replayBtn) replayBtn.disabled = !has && !this._isReplaying;
    if (midBtn) midBtn.disabled = this.rawMidiLog.length === 0;
    if (pdfBtn) pdfBtn.disabled = !has;
    if (clrBtn) clrBtn.disabled = !has;
  }

  _clearCapture() {
    this.stopReplay();
    this.rawMidiLog = [];
    this.phraseHistory = [];
    this.heldNotes.clear();
    this._syncCaptureBar();
    this._staffDirty = true;
    this._queueStageFrame();
  }

  stopReplay() {
    this.midi.stopReplay();
  }

  _toggleReplay() {
    if (this._isReplaying) {
      this.stopReplay();
      return;
    }

    const log = this.rawMidiLog;
    if (!Array.isArray(log) || log.length === 0) {
      return;
    }

    this.controller.unlock();

    const sorted = log
      .slice()
      .sort((a, b) => a.t - b.t);

    const origin = sorted[0].t;

    const events = sorted.map((entry) => {
      const normalized = { ...entry, ms: entry.t - origin };

      if (normalized.type === "pedal" && normalized.depth == null) {
        normalized.depth = Number(Boolean(normalized.down));
      }

      return normalized;
    });

    const last = events[events.length - 1];

    this.midi.playReplay({
      events,
      durationMs: last.ms,
    });
  }

  _bindMidi() {
    this.controller.on("key:visual", ({ midi, velocity, record, pressed, active, layer, time }) => {
      this.chord.note({ midi, pressed, active, time });
      if (pressed) {
        if (record) this._recordPlayedNoteOn(midi, velocity, time);
        this._pendingPulse = velocity;
        this._pendingLayer = layer;
      } else if (record) {
        this._recordPlayedNoteOff(midi, time);
      }
      this._queueStageFrame();
    });

    this.controller.on("pedal:change", ({ down, depth, locked, record, liveDown, time }) => {
      if (record) this._recordPedal(liveDown, time);
      const pedal = this.root.querySelector("#stage-sustain-btn");
      pedal.style.setProperty("--pedal-depth", depth);
      pedal.classList.toggle("is-down", down);
      this.root.querySelector("#stage-sustain-lock").classList.toggle("is-active", locked);
      this.chord.setPedal(down);
      this._queueStageFrame();
    });
  }

  pauseVisualTimers() {
    this._visualsPaused = true;
    window.cancelAnimationFrame(this._stageFrame);
    this._stageFrame = null;
    if (this._clearStaffTimer !== null) this._clearHarmony();
    for (const key of ["_chordTimer", "_dynTimer", "_pulseTimer", "_clearStaffTimer", "_pdfResizeTimer"]) {
      window.clearTimeout(this[key]);
      this[key] = null;
    }
    this._pendingPulse = null;
    this._pendingLayer = null;
    this.root.querySelector("#stage-jellyfish-wrap").classList.remove("is-pulsing");
    this.root.querySelectorAll("#stage-dyn-meter .is-lit").forEach(el => el.classList.remove("is-lit"));
  }

  resumeVisualTimers() {
    if (!this._visualsPaused) return;
    this._visualsPaused = false;
    this._queueStageFrame();
    if (this.scoreMode && this.pdfDoc) this._schedulePdfRender();
  }

  _queueStageFrame() {
    // panic() can still deliver queued key releases after the page has hidden.
    if (!this._visualsPaused && this._stageFrame === null) {
      this._stageFrame = window.requestAnimationFrame(now => this._flushStageFrame(now));
    }
  }

  _flushStageFrame(now) {
    this._stageFrame = null;
    if (this._captureDirty) {
      this._captureDirty = false;
      this._syncCaptureBar();
    }
    if (this._pendingPulse !== null) {
      if (now >= this._nextPulse) {
        this._nextPulse = now + 250;
        this._pulseJellyfish(this._pendingPulse);
      }
      this._pendingPulse = null;
    }
    if (this._pendingLayer !== null) {
      this._flashDynamicLayer(this._pendingLayer);
      this._pendingLayer = null;
    }
    const clock = performance.now();
    this.chord.flush(clock);
    window.clearTimeout(this._chordTimer);
    const next = this.chord.nextUpdateAt(clock);
    if (Number.isFinite(next)) {
      this._chordTimer = window.setTimeout(() => this._queueStageFrame(), Math.max(1, next - clock));
    }
    if (this._staffDirty && this.showStaff && !this.scoreMode) {
      if (now >= this._nextStaffFrame) {
        this._staffDirty = false;
        this._nextStaffFrame = now + 1000 / 30;
        this._renderHistoryStaff();
      } else this._queueStageFrame();
    }
  }

  releasePedalPointer(id) {
    if (this.pedalPointers?.delete(id)) this.controller.setPedal(0, "touch:" + id);
  }

  releasePedalPointers() {
    const btn = this.root.querySelector("#stage-sustain-btn");
    for (const id of this.pedalPointers?.keys() ?? []) {
      this.releasePedalPointer(id);
      try {
        if (btn?.hasPointerCapture(id)) btn.releasePointerCapture(id);
      } catch {
        // The pointer may have already ended natively.
      }
    }
  }

  _flashDynamicLayer(layer) {
    const meter = this.root.querySelector("#stage-dyn-meter");
    if (!meter) return;
    meter.querySelectorAll("[data-dyn]").forEach((el) => {
      el.classList.toggle("is-lit", el.dataset.dyn === layer);
    });
    window.clearTimeout(this._dynTimer);
    this._dynTimer = window.setTimeout(() => {
      meter.querySelectorAll("[data-dyn]").forEach((el) => el.classList.remove("is-lit"));
    }, 850);
  }

  _pulseJellyfish(velocity) {
    const wrap = this.root.querySelector("#stage-jellyfish-wrap");
    if (!wrap) return;
    wrap.style.setProperty("--jf-energy", String((0.45 + velocity * 0.55).toFixed(2)));
    wrap.classList.add("is-pulsing");
    // Two small, infrequent node replacements restart CSS animation without measuring layout.
    wrap.querySelectorAll(".jf-ripple").forEach(ripple => ripple.replaceWith(ripple.cloneNode(false)));
    window.clearTimeout(this._pulseTimer);
    this._pulseTimer = window.setTimeout(() => wrap.classList.remove("is-pulsing"), 950);
  }

  _renderHarmony({ name, midis }) {
    const chordEl = this.root.querySelector("#stage-chord-name");
    const notesEl = this.root.querySelector("#stage-notes-strip");
    if (!chordEl || !notesEl) return;
    window.clearTimeout(this._clearStaffTimer);
    this._clearStaffTimer = null;
    chordEl.classList.toggle("is-lit", midis.length > 0);
    if (midis.length > 0) {
      chordEl.textContent = name;
      notesEl.textContent = midis.map(midi => formatNote(midi)).join("  ·  ");
    } else {
      this._clearStaffTimer = window.setTimeout(() => {
        this._clearStaffTimer = null;
        this._clearHarmony();
      }, 1600);
    }
  }

  _clearHarmony() {
    this.root.querySelector("#stage-chord-name").textContent = "Jellyfish";
    this.root.querySelector("#stage-notes-strip").textContent = "Steinway 88 · pp / mf / ff";
  }

  _renderHistoryStaff() {
    const mount = this.root.querySelector("#stage-staff-mount");
    if (!mount) return;
    const windowSize = 10;
    const score = transcribe(this.phraseHistory, this.clock, this.captureOffset);
    const slice = score.events.slice(-windowSize);
    const events = slice.map((ev, idx) => ({
      ...ev,
      state: idx === slice.length - 1 ? "active" : "pending",
    }));
    renderStaffSvg(mount, {
      clef: "grand",
      label: this._t("stageStaffTitle"),
      keySig: score.keySig,
      signature: score.signature,
      width: 780,
      fixedSlots: windowSize,
      events,
      showGuideHints: false,
    });
  }
}
