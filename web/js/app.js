/**
 * FP-30X Piano Studio 主应用入口
 * - 统一调度首屏概览、识谱特训、练琴手账、PDF 谱库、88 键琴条与全局设置
 */

import { PianoAudioEngine, midiToNoteName } from "./audio-engine.js";
import { MidiBridge, DEMO_PERFORMANCES } from "./midi-bridge.js";
import { PianoKeyboardView } from "./piano-keyboard.js";
import { StageModule } from "./stage-module.js";
import { QuizModule } from "./quiz-module.js";
import { MemoryModule } from "./memory-module.js";
import { LibraryModule } from "./library-module.js";
import { RouletteModule } from "./roulette-module.js";

const BASE_PATH = window.location.pathname.startsWith("/piano") ? "/piano" : "";
const apiUrl = (url) => (url.startsWith("/") ? `${BASE_PATH}${url}` : url);

const api = {
  async get(url) {
    const res = await fetch(apiUrl(url), { cache: "no-store", credentials: "include" });
    return res.json();
  },
  async post(url, body) {
    const res = await fetch(apiUrl(url), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return res.json();
  },
  async put(url, body) {
    const res = await fetch(apiUrl(url), {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return res.json();
  },
  async patch(url, body) {
    const res = await fetch(apiUrl(url), {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return res.json();
  },
  async del(url) {
    const res = await fetch(apiUrl(url), { method: "DELETE", credentials: "include" });
    return res.json();
  },
};

const SAMPLE_MANIFEST_KEY = "jellyfish_sample_manifest_v1";

function buildOfflineSteinwayManifest() {
  const flats = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const list = [];
  for (let midi = 21; midi <= 108; midi++) {
    const oct = Math.floor(midi / 12) - 1;
    const name = `${flats[midi % 12]}${oct}`;
    list.push({ name, layer: "mf", url: `assets/samples/${name}.mp3` });
  }
  // 小三度锚点对应 pp / ff 真实力度层（若 SW 离线缓存中已存在则直接命中）
  const anchors = [
    21, 22, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60,
    63, 66, 69, 72, 75, 78, 81, 84, 87, 90, 93, 96, 99, 102, 105, 108,
  ];
  for (const layer of ["pp", "ff"]) {
    for (const midi of anchors) {
      const oct = Math.floor(midi / 12) - 1;
      const name = `${flats[midi % 12]}${oct}`;
      list.push({ name, layer, url: `assets/samples/${layer}/${name}.mp3` });
    }
  }
  return list;
}

function loadCachedSampleManifest() {
  try {
    const raw = localStorage.getItem(SAMPLE_MANIFEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length >= 88) return parsed;
    }
  } catch {
    // ignore
  }
  return buildOfflineSteinwayManifest();
}

const state = {
  view: "stage", // stage | overview | quiz | memory | library | roulette
  settings: {},
  pieces: [],
  calendar: { calendar: [], streak_days: 0, today_minutes: 0, today_quiz_attempts: 0 },
  reminders: [],
  quizStats: {},
  scores: [],
  mountedScores: [],
  network: {},
  gdriveCandidates: [],
  localSamples: [],
  offlineMode: false,
};

const audio = new PianoAudioEngine();
const midi = new MidiBridge(audio);
let keyboardView = null;
let stageMod = null;
let quizMod = null;
let memoryMod = null;
let libraryMod = null;
let rouletteMod = null;

function showToast(msg, kind = "normal") {
  const host = document.getElementById("toast-host");
  if (!host || !msg) return;
  const item = document.createElement("div");
  item.className = `toast toast--${kind}`;
  item.textContent = msg;
  host.appendChild(item);
  setTimeout(() => {
    item.classList.add("is-leaving");
    setTimeout(() => item.remove(), 220);
  }, 2600);
}

function switchView(nextView) {
  state.view = nextView;
  document.body.classList.toggle("view-is-stage", nextView === "stage");
  if (nextView !== "stage") {
    document.body.classList.remove("is-pure-stage");
    document.body.classList.remove("is-score-theater");
  }
  document.querySelectorAll("[data-nav-view]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.navView === nextView);
  });
  document.querySelectorAll("[data-view-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.viewPanel !== nextView;
  });
  quizMod?.setActiveView(nextView === "quiz");
  libraryMod?.setActiveView(nextView === "library");
  if (nextView === "roulette") {
    rouletteMod?.mount();
    rouletteMod?.loadHistory();
  }
  if (nextView === "overview") {
    renderOverview();
  }
  if (nextView === "stage") {
    const dock = document.getElementById("piano-dock");
    if (dock?.classList.contains("is-collapsed")) {
      dock.classList.remove("is-collapsed");
      const btn = document.getElementById("dock-collapse-btn");
      if (btn) btn.textContent = "收起";
    }
    syncDockCssHeight();
  }
}

function syncDockCssHeight() {
  const dock = document.getElementById("piano-dock");
  if (!dock) return;
  const h = dock.getBoundingClientRect().height || 180;
  document.documentElement.style.setProperty("--dock-total-h", `${Math.round(h)}px`);
}

const APP_BUILD_TAG = "v23";

async function hardRefreshApp() {
  const btn = document.getElementById("hard-refresh-btn");
  if (btn?.classList.contains("is-spinning")) return;
  btn?.classList.add("is-spinning");
  showToast("正在检查并拉取最新版本...");

  // 先做快速连通探测（1.8s 超时），防止离线误清本地壳缓存导致无法打开
  let reachable = false;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1800);
    const probe = await fetch(apiUrl(`/api/health?_t=${Date.now()}`), {
      cache: "no-store",
      credentials: "include",
      signal: ctrl.signal,
    });
    window.clearTimeout(timer);
    reachable = probe.ok;
  } catch {
    reachable = false;
  }

  if (!reachable) {
    btn?.classList.remove("is-spinning");
    showToast("当前离线，已保留本地缓存版本（施坦威音源正常可用）");
    return;
  }

  try {
    sessionStorage.setItem("jellyfish_just_refreshed", String(Date.now()));
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.includes("steinway-samples"))
          .map((k) => caches.delete(k))
      );
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  url.searchParams.set("_r", String(Date.now()));
  window.location.replace(url.toString());
}

function checkJustRefreshedToast() {
  try {
    const flag = sessionStorage.getItem("jellyfish_just_refreshed");
    if (flag) {
      sessionStorage.removeItem("jellyfish_just_refreshed");
      const elapsed = Math.max(0.1, (Date.now() - Number(flag)) / 1000).toFixed(1);
      showToast(`✅ 刷新完成，已加载最新版（${APP_BUILD_TAG} · ${elapsed}s）`);
    }
    // 清理地址栏残留的 _r 刷新参数
    const u = new URL(window.location.href);
    if (u.searchParams.has("_r")) {
      u.searchParams.delete("_r");
      window.history.replaceState({}, "", u.toString());
    }
  } catch {
    // ignore
  }
}

function renderOverview() {
  const root = document.getElementById("view-overview");
  if (!root) return;

  const activePieces = state.pieces
    .filter((p) => p.status === "hands_separate" || p.status === "tempo_building")
    .slice(0, 4);
  const recentPieces =
    activePieces.length > 0
      ? activePieces
      : state.pieces.filter((p) => p.category === "czerny849").slice(0, 4);

  const calDays = state.calendar?.calendar || [];
  const streak = state.calendar?.streak_days || 0;
  const todayMin = state.calendar?.today_minutes || 0;
  const todayQuiz = state.calendar?.today_quiz_attempts || 0;
  const bassStat = state.quizStats?.by_clef?.bass;
  const weakest = (state.quizStats?.weakest || []).slice(0, 4);

  root.innerHTML = `
    <div class="overview-grid">
      <section class="overview-primary">
        <div class="section-head">
          <div>
            <h1>今日练琴工作台</h1>
            <p class="section-sub">先花 3 分钟唤醒识谱反应，再接着上次停下的小节打磨 849 与古典小曲。</p>
          </div>
          <button type="button" class="btn btn-primary" id="ov-go-quiz">开始 3 分钟识谱特训</button>
        </div>

        <div class="kpi-row">
          <div class="kpi-item">
            <span class="kpi-label">连续打卡</span>
            <strong class="kpi-value tabular">${streak} 天</strong>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">今日练习</span>
            <strong class="kpi-value tabular">${todayMin} 分钟</strong>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">今日识谱题量</span>
            <strong class="kpi-value tabular">${todayQuiz} 题</strong>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">低音谱表均速</span>
            <strong class="kpi-value tabular">${bassStat ? `${bassStat.avg_ms} ms` : "待测试"}</strong>
          </div>
        </div>

        ${
          state.reminders.length > 0
            ? `
          <div class="panel-block reminder-block">
            <div class="panel-head">
              <h2>防手生温习提醒</h2>
              <span class="muted-note">这些已掌握曲目有一阵没碰了，花 2 分钟过一遍手感</span>
            </div>
            <div class="reminder-list">
              ${state.reminders
                .map(
                  (r) => `
                <button type="button" class="reminder-row" data-jump-piece="${r.id}">
                  <strong>${r.title}</strong>
                  <span class="tabular">${r.days_ago} 天未练 · 稳态 ${r.current_bpm || r.target_bpm} BPM</span>
                </button>`
                )
                .join("")}
            </div>
          </div>`
            : ""
        }

        <div class="panel-block">
          <div class="panel-head">
            <h2>当前在练与车尔尼 849 进度</h2>
            <button type="button" class="link-btn" id="ov-go-memory">进入完整手账</button>
          </div>
          <div class="overview-piece-list">
            ${recentPieces
              .map((p) => {
                const pct = p.target_bpm ? Math.min(100, Math.round((p.current_bpm / p.target_bpm) * 100)) : 0;
                return `
                  <button type="button" class="ov-piece-row" data-jump-piece="${p.id}">
                    <div class="ov-piece-row__main">
                      <strong>${p.title}</strong>
                      <span class="muted-note">${p.key_signature}${p.last_measure ? ` · 上次停在 ${p.last_measure}` : ""}</span>
                    </div>
                    <div class="ov-piece-row__right">
                      <span class="tabular">${p.current_bpm || 0} / ${p.target_bpm} BPM</span>
                      <div class="mini-bar"><div class="mini-bar__fill" style="width:${pct}%"></div></div>
                    </div>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>

        <div class="panel-block">
          <div class="panel-head">
            <h2>近 12 周练琴打卡日历</h2>
            <span class="muted-note">练曲与识谱特训自动计入</span>
          </div>
          <div class="calendar-grid">
            ${calDays
              .map((d) => {
                const lvl = d.minutes === 0 ? 0 : d.minutes < 10 ? 1 : d.minutes < 25 ? 2 : 3;
                return `<span class="cal-cell cal-cell--${lvl}" title="${d.date}：${d.minutes} 分钟"></span>`;
              })
              .join("")}
          </div>
        </div>
      </section>

      <aside class="overview-aside">
        <div class="panel-block">
          <div class="panel-head">
            <h3>识谱薄弱音位聚焦</h3>
            <button type="button" class="link-btn" id="ov-go-weak-quiz">定向刷题</button>
          </div>
          ${
            weakest.length === 0
              ? `<p class="empty-hint">还没开始识谱测验。现在即使不在家，也能用电脑键盘（Z–M / Q–P）或底部 88 键立即练习。</p>`
              : weakest
                  .map(
                    (w) => `
                  <div class="weak-row">
                    <span class="weak-row__label">${w.note_label}</span>
                    <span class="weak-row__meta tabular">${w.avg_ms} ms · ${w.accuracy}%</span>
                  </div>`
                  )
                  .join("")
          }
        </div>

        <div class="panel-block">
          <div class="panel-head">
            <h3>离线示范与音色试听</h3>
          </div>
          <p class="panel-note">播放内置模拟 MIDI 演奏，体验真实力度波动与 88 键动态联动。</p>
          <div class="demo-list">
            ${Object.entries(DEMO_PERFORMANCES)
              .map(
                ([k, d]) => `
                <button type="button" class="demo-row" data-play-demo="${k}">
                  <span>${d.name}</span>
                  <span class="tabular">${d.composer || "MIDI"}</span>
                </button>`
              )
              .join("")}
          </div>
        </div>

        <div class="panel-block">
          <div class="panel-head">
            <h3>乐谱库与 iPad 同步</h3>
            <button type="button" class="link-btn" id="ov-go-library">打开乐谱台</button>
          </div>
          <p class="panel-note">
            当前谱库共 <strong class="tabular">${state.scores.length}</strong> 本 PDF。支持 A0 最低音与踏板免抬手翻页、一键归档到 Google Drive，或局域网扫码直传 iPad。
          </p>
        </div>
      </aside>
    </div>
  `;

  root.querySelector("#ov-go-quiz")?.addEventListener("click", () => switchView("quiz"));
  root.querySelector("#ov-go-weak-quiz")?.addEventListener("click", () => switchView("quiz"));
  root.querySelector("#ov-go-memory")?.addEventListener("click", () => switchView("memory"));
  root.querySelector("#ov-go-library")?.addEventListener("click", () => switchView("library"));

  root.querySelectorAll("[data-jump-piece]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView("memory");
      memoryMod.selectPieceById(Number(btn.dataset.jumpPiece));
    });
  });

  root.querySelectorAll("[data-play-demo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.playDemo;
      if (midi.demoPlayingKey === key) {
        midi.stopDemo();
      } else {
        midi.playDemo(key);
      }
    });
  });
}

function setupDockControls() {
  const dock = document.getElementById("piano-dock");
  const toggleBtn = document.getElementById("dock-collapse-btn");
  const profileSelect = document.getElementById("dock-audio-profile");
  const zoomSlider = document.getElementById("dock-zoom-slider");
  const zoomMinus = document.getElementById("dock-zoom-minus");
  const zoomPlus = document.getElementById("dock-zoom-plus");
  const zoomReadout = document.getElementById("dock-zoom-readout");
  const octaveMinus = document.getElementById("dock-oct-minus");
  const octavePlus = document.getElementById("dock-oct-plus");
  const octaveReadout = document.getElementById("dock-oct-readout");
  const keyHintsToggle = document.getElementById("dock-keyhints-toggle");
  const stopDemoBtn = document.getElementById("dock-stop-demo");
  const volumeSlider = document.getElementById("dock-volume");
  const noteReadout = document.getElementById("dock-note-readout");
  const pedalReadout = document.getElementById("dock-pedal-readout");

  toggleBtn.addEventListener("click", () => {
    const collapsed = dock.classList.toggle("is-collapsed");
    toggleBtn.textContent = collapsed ? "展开" : "收起";
    window.setTimeout(syncDockCssHeight, 30);
  });

  const updateZoomUi = (ratio) => {
    const pct = Math.round(ratio * 100);
    if (zoomSlider) zoomSlider.value = String(pct);
    if (zoomReadout) {
      if (keyboardView?.viewMode === "dual88") {
        zoomReadout.textContent = "88×2";
      } else {
        const vis = keyboardView ? Math.round((keyboardView.scrollerEl?.clientWidth || 1000) / keyboardView.whiteKeyWidth) : 16;
        zoomReadout.textContent = `${vis}白键`;
      }
    }
    syncDockCssHeight();
  };

  document.querySelectorAll("[data-dock-kb-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      keyboardView.setViewMode(btn.dataset.dockKbMode);
    });
  });

  if (zoomSlider) {
    zoomSlider.value = String(Math.round(keyboardView.zoomRatio * 100));
    zoomSlider.addEventListener("input", () => {
      const r = Number(zoomSlider.value) / 100;
      keyboardView.applyZoom(r, { preserveCenter: true, save: true });
      updateZoomUi(r);
    });
  }
  zoomMinus?.addEventListener("click", () => {
    const r = Math.max(0, keyboardView.zoomRatio - 0.14);
    keyboardView.applyZoom(r, { preserveCenter: true, save: true });
    updateZoomUi(r);
  });
  zoomPlus?.addEventListener("click", () => {
    const r = Math.min(1, keyboardView.zoomRatio + 0.14);
    keyboardView.applyZoom(r, { preserveCenter: true, save: true });
    updateZoomUi(r);
  });
  updateZoomUi(keyboardView.zoomRatio);

  profileSelect.addEventListener("change", async () => {
    const val = profileSelect.value;
    if ((val === "steinway_grand" || val === "custom_samples") && !audio.samplesLoaded) {
      if (state.localSamples.length === 0) {
        showToast("尚未在 web/assets/samples/ 找到施坦威采样音频，已保持合成音色", "error");
        profileSelect.value = audio.profile;
        return;
      }
      showToast("正在加载施坦威 88 键实录音源...");
      const n = await audio.loadLocalSamples(state.localSamples);
      showToast(`🎹 施坦威三角琴音源就绪（${n} 键实录）`);
    }
    audio.setProfile(val);
    api.put("/api/settings", { audio_profile: val }).catch(() => {});
  });

  const updateOctaveLabel = () => {
    const base = 3 + midi.octaveOffset;
    octaveReadout.textContent = `C${base}–E${base + 2}`;
  };

  octaveMinus.addEventListener("click", () => {
    midi.setOctaveOffset(midi.octaveOffset - 1);
    updateOctaveLabel();
  });
  octavePlus.addEventListener("click", () => {
    midi.setOctaveOffset(midi.octaveOffset + 1);
    updateOctaveLabel();
  });
  updateOctaveLabel();

  keyHintsToggle.addEventListener("change", () => {
    keyboardView.setShowKeyHints(keyHintsToggle.checked);
  });

  volumeSlider.addEventListener("input", () => {
    audio.setVolume(Number(volumeSlider.value));
  });

  stopDemoBtn.addEventListener("click", () => midi.stopDemo());

  midi.on("noteon", ({ midi: m, velocity }) => {
    noteReadout.textContent = `${midiToNoteName(m)} · 力度 ${Math.round(velocity * 127)}`;
  });

  midi.on("pedal", ({ down }) => {
    pedalReadout.textContent = down ? "Ped. ●" : "Ped. ○";
    pedalReadout.classList.toggle("is-pedal-down", down);
  });

  midi.on("demoState", ({ playing, name }) => {
    stopDemoBtn.hidden = !playing;
    if (playing) showToast(`正在示范演奏：${name}`);
  });

  midi.on("status", ({ connected, message }) => {
    const pill = document.getElementById("midi-status-text");
    if (pill) {
      pill.textContent = message;
      pill.classList.toggle("is-connected", connected);
    }
    updateOctaveLabel();
  });
}

function setupSettingsDialog() {
  const dialog = document.getElementById("settings-dialog");
  const openBtn = document.getElementById("open-settings-btn");
  const form = document.getElementById("settings-form");
  const testBtn = document.getElementById("settings-test-gdrive");
  const candidatesWrap = document.getElementById("settings-gdrive-candidates");

  const populate = () => {
    form.elements.gdrive_sync_dir.value = state.settings.gdrive_sync_dir || "";
    form.elements.review_remind_days.value = state.settings.review_remind_days || "10";
    form.elements.page_turn_midi_note.value = state.settings.page_turn_midi_note || "21";
    form.elements.page_turn_pedal_double_tap.checked = String(state.settings.page_turn_pedal_double_tap) === "1";

    if (state.gdriveCandidates.length > 0) {
      candidatesWrap.innerHTML =
        `<span class="muted-note">自动探测到的 Google Drive 候选路径：</span>` +
        state.gdriveCandidates
          .map((c) => `<button type="button" class="link-btn candidate-path" data-fill-dir="${c}">${c}</button>`)
          .join("");
      candidatesWrap.querySelectorAll("[data-fill-dir]").forEach((btn) => {
        btn.addEventListener("click", () => {
          form.elements.gdrive_sync_dir.value = btn.dataset.fillDir;
        });
      });
    } else {
      candidatesWrap.innerHTML = `<span class="muted-note">未自动探测到 Google Drive 挂载盘，可手动粘贴目标同步文件夹路径。</span>`;
    }
  };

  openBtn.addEventListener("click", () => {
    populate();
    dialog.showModal();
  });

  dialog.querySelectorAll("[data-close-dialog]").forEach((b) =>
    b.addEventListener("click", () => dialog.close())
  );

  testBtn.addEventListener("click", async () => {
    const dir = form.elements.gdrive_sync_dir.value.trim();
    const res = await api.post("/api/settings/test-gdrive", { gdrive_sync_dir: dir });
    if (res.ok) {
      showToast(res.message);
    } else {
      showToast(res.error || "目录校验失败", "error");
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      gdrive_sync_dir: form.elements.gdrive_sync_dir.value.trim(),
      review_remind_days: String(form.elements.review_remind_days.value || "10"),
      page_turn_midi_note: String(form.elements.page_turn_midi_note.value || "21"),
      page_turn_pedal_double_tap: form.elements.page_turn_pedal_double_tap.checked ? "1" : "0",
    };
    const res = await api.put("/api/settings", payload);
    if (res.ok) {
      state.settings = res.settings;
      libraryMod.hydrate({ settings: state.settings });
      dialog.close();
      showToast("工作室设置已保存");
    }
  });
}

function setupMobileSyncDialog() {
  const dialog = document.getElementById("mobile-sync-dialog");
  const openBtn = document.getElementById("open-mobile-sync-btn");
  const qrBox = document.getElementById("mobile-qr-box");
  const qrLink = document.getElementById("mobile-qr-link");
  const gdriveBtn = document.getElementById("desktop-gdrive-snap-btn");
  const importBtn = document.getElementById("desktop-import-snap-btn");
  const importInput = document.getElementById("desktop-import-snap-file");

  const refreshFromServer = async () => {
    const data = await api.get("/api/bootstrap");
    if (!data.ok) return;
    state.pieces = data.pieces || state.pieces;
    state.calendar = data.calendar || state.calendar;
    state.reminders = data.reminders || state.reminders;
    state.quizStats = data.quiz_stats || state.quizStats;
    state.scores = data.scores || state.scores;
    quizMod.updateStats(state.quizStats);
    memoryMod.setPieces(state.pieces);
    libraryMod.hydrate({ scores: state.scores, pieces: state.pieces });
    if (state.view === "overview") renderOverview();
  };

  openBtn.addEventListener("click", () => {
    const url =
      state.network.remote_mobile_url ||
      state.network.mobile_url ||
      `${window.location.origin}${BASE_PATH}/mobile.html`;
    qrLink.href = url;
    qrLink.textContent = url;
    const exportLink = document.getElementById("desktop-export-snap-link");
    if (exportLink) exportLink.href = apiUrl("/api/sync/export");
    if (window.qrcode) {
      const qr = window.qrcode(0, "M");
      qr.addData(url);
      qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 3 });
    }
    dialog.showModal();
  });

  dialog.querySelectorAll("[data-close-dialog]").forEach((b) =>
    b.addEventListener("click", () => dialog.close())
  );

  gdriveBtn.addEventListener("click", async () => {
    let dir = (state.settings.gdrive_sync_dir || "").trim();
    if (!dir) {
      const hint = state.gdriveCandidates[0] || "G:\\我的云端硬盘\\FP30X-Piano-Scores";
      const entered = window.prompt("请输入本机 Google Drive 同步目录路径：", hint);
      if (!entered) return;
      dir = entered.trim();
    }
    const res = await api.post("/api/sync/gdrive-snapshot", { gdrive_sync_dir: dir });
    if (res.ok) {
      const s = res.summary || {};
      await refreshFromServer();
      showToast(`Drive 快照已双向同步（新增 ${s.added_attempts || 0} 题识谱、${s.added_logs || 0} 条打卡）`);
    } else {
      showToast(res.error || "同步失败", "error");
    }
  });

  importBtn.addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const f = importInput.files?.[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const res = await api.post("/api/sync/merge", parsed);
      if (res.ok) {
        const s = res.summary || {};
        await refreshFromServer();
        showToast(`快照导入合并完成：新增 ${s.added_attempts || 0} 题识谱、${s.added_logs || 0} 条打卡`);
      } else {
        showToast(res.error || "合并失败", "error");
      }
    } catch (err) {
      showToast(`文件解析失败：${err.message}`, "error");
    } finally {
      importInput.value = "";
    }
  });
}

async function bootstrap() {
  keyboardView = new PianoKeyboardView(
    document.getElementById("piano-keyboard-mount"),
    midi,
    {
      minimapEl: document.getElementById("piano-minimap"),
      onHeightChange: ({ mode, visibleWhiteKeys }) => {
        const readout = document.getElementById("dock-zoom-readout");
        if (readout) {
          readout.textContent = mode === "dual88" ? "88×2" : `${Math.max(7, Math.round(visibleWhiteKeys || 16))}白键`;
        }
        syncDockCssHeight();
        if (stageMod?.scoreMode && stageMod?.pdfDoc) {
          stageMod._schedulePdfRender(80);
        }
      },
      onModeChange: (mode) => {
        document.querySelectorAll("[data-dock-kb-mode]").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.dockKbMode === mode);
        });
        stageMod?.syncKeyboardModeUi(mode);
      },
      onSustainChange: (payload) => {
        stageMod?.syncSustainFromKeyboard(payload);
      },
    }
  );
  document.querySelectorAll("[data-dock-kb-mode]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.dockKbMode === keyboardView.viewMode);
  });
  setupDockControls();
  setupSettingsDialog();
  setupMobileSyncDialog();

  document.getElementById("hard-refresh-btn")?.addEventListener("click", hardRefreshApp);
  checkJustRefreshedToast();

  document.querySelectorAll("[data-nav-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.navView));
  });

  stageMod = new StageModule({
    rootEl: document.getElementById("view-stage"),
    midiBridge: midi,
    audioEngine: audio,
    keyboardView,
    notify: (msg, kind) => showToast(msg, kind || "normal"),
    onScoresUpdated: (scores) => {
      state.scores = scores;
      libraryMod?.hydrate({ scores: state.scores });
    },
  });

  quizMod = new QuizModule({
    rootEl: document.getElementById("view-quiz"),
    midiBridge: midi,
    keyboardView,
    audioEngine: audio,
    api,
    onStatsUpdated: (quizStats, calendar) => {
      if (quizStats) state.quizStats = quizStats;
      if (calendar) state.calendar = calendar;
    },
  });

  memoryMod = new MemoryModule({
    rootEl: document.getElementById("view-memory"),
    api,
    onDataChanged: ({ pieces, calendar, reminders, toast, toastKind }) => {
      if (pieces) {
        state.pieces = pieces;
        libraryMod.hydrate({ pieces });
      }
      if (calendar) state.calendar = calendar;
      if (reminders) state.reminders = reminders;
      if (toast) showToast(toast, toastKind);
    },
    onOpenScore: (scoreId) => {
      switchView("library");
      libraryMod.openScoreById(scoreId);
    },
  });

  libraryMod = new LibraryModule({
    rootEl: document.getElementById("view-library"),
    midiBridge: midi,
    api,
    onDataChanged: ({ scores, settings, toast, toastKind }) => {
      if (scores) {
        state.scores = scores;
        stageMod?.setScores(state.scores, state.mountedScores);
      }
      if (settings) state.settings = settings;
      if (toast) showToast(toast, toastKind);
    },
  });

  rouletteMod = new RouletteModule({
    rootEl: document.getElementById("view-roulette"),
    apiBase: BASE_PATH,
    compact: false,
    onPiecesUpdated: (pieces) => {
      state.pieces = pieces;
      memoryMod?.setPieces(pieces);
      libraryMod?.hydrate({ pieces });
    },
    notify: (msg, kind) => showToast(msg, kind || "normal"),
  });

  // 首次用户交互解锁 iPad/iOS AudioContext（在线与离线均需）
  const unlockOnce = () => {
    audio.unlock();
    window.removeEventListener("pointerdown", unlockOnce, true);
    window.removeEventListener("keydown", unlockOnce, true);
  };
  window.addEventListener("pointerdown", unlockOnce, true);
  window.addEventListener("keydown", unlockOnce, true);

  let bootstrapOk = false;
  try {
    const data = await api.get("/api/bootstrap");
    if (data.ok) {
      bootstrapOk = true;
      state.offlineMode = false;
      state.settings = data.settings || {};
      state.pieces = data.pieces || [];
      state.calendar = data.calendar || state.calendar;
      state.reminders = data.reminders || [];
      state.quizStats = data.quiz_stats || {};
      state.scores = data.scores || [];
      state.mountedScores = data.mounted_scores || [];
      state.network = data.network || {};
      state.gdriveCandidates = data.gdrive_candidates || [];
      state.localSamples = data.local_samples || [];

      if (state.localSamples.length > 0) {
        try {
          localStorage.setItem(SAMPLE_MANIFEST_KEY, JSON.stringify(state.localSamples));
        } catch {
          // ignore
        }
      }

      const profileSel = document.getElementById("dock-audio-profile");
      const hasSamples = state.localSamples.length > 0;
      let targetProfile = state.settings.audio_profile || (hasSamples ? "steinway_grand" : "grand_warm");
      if (hasSamples && (targetProfile === "grand_warm" || targetProfile === "custom_samples")) {
        targetProfile = "steinway_grand";
      }
      if (!hasSamples && targetProfile === "steinway_grand") {
        targetProfile = "grand_warm";
      }
      if (profileSel) {
        profileSel.value = targetProfile;
      }
      audio.setProfile(targetProfile);

      if (hasSamples) {
        const normalizedSamples = state.localSamples.map((s) => ({
          ...s,
          url: s.url.startsWith("/") ? apiUrl(s.url) : s.url,
        }));
        state.localSamples = normalizedSamples;
        audio.loadLocalSamples(normalizedSamples).then(() => {
          const sum = audio.getLoadedLayerSummary();
          if (sum.total > 0 && targetProfile === "steinway_grand") {
            const label =
              sum.activeLayers >= 3
                ? `🎹 施坦威三层力度就绪（pp ${sum.pp} · mf ${sum.mf} · ff ${sum.ff}）`
                : `🎹 施坦威三角琴音源就绪（${sum.mf} 键实录）`;
            showToast(label);
          }
        });
      }

      stageMod?.setScores(state.scores, state.mountedScores);
      quizMod.updateStats(state.quizStats);
      memoryMod.setPieces(state.pieces);
      libraryMod.hydrate({
        scores: state.scores,
        pieces: state.pieces,
        settings: state.settings,
        network: state.network,
        gdriveCandidates: state.gdriveCandidates,
      });
    }
  } catch {
    bootstrapOk = false;
  }

  // 纯离线模式无缝降级：不报错，直接从本地 Service Worker 永久缓存拉起三层施坦威音源与全功能演奏台
  if (!bootstrapOk) {
    state.offlineMode = true;
    const offlineSamples = loadCachedSampleManifest().map((s) => ({
      ...s,
      url: s.url.startsWith("/") ? apiUrl(s.url) : s.url,
    }));
    state.localSamples = offlineSamples;
    const profileSel = document.getElementById("dock-audio-profile");
    if (profileSel) profileSel.value = "steinway_grand";
    audio.setProfile("steinway_grand");
    stageMod?.setScores([], []);
    audio.loadLocalSamples(offlineSamples).then(() => {
      const sum = audio.getLoadedLayerSummary();
      if (sum.total > 0) {
        showToast(`离线演奏就绪 · 施坦威本地音源（${sum.total} 采样）`);
      } else {
        showToast("离线模式已就绪（连网打开一次即可永久缓存施坦威音源）");
      }
    });
  }

  renderOverview();
  switchView("stage");
  await midi.initWebMidi();
  window.setTimeout(() => {
    keyboardView.centerMiddleC(false);
    syncDockCssHeight();
  }, 120);
}

// 注册 Service Worker（桌面/iPad 同样享受施坦威 88 键永久缓存与一键热刷新）
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${BASE_PATH}/sw.js`).catch(() => {});
}

bootstrap();
