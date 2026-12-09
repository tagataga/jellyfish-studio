/** Jellyfish Studio 演奏台入口 */

import { PianoAudioEngine, midiToNoteName } from "./audio-engine.js";
import { PianoController } from "./core/piano-controller.js";
import { MidiBridge } from "./midi-bridge.js";
import { PianoKeyboardView } from "./piano-keyboard.js";
import { StageModule } from "./stage-module.js";

const AUDIO_PROFILE_KEY = "jellyfish_audio_profile_v1";

const audio = new PianoAudioEngine();
const controller = new PianoController(audio, (render) => requestAnimationFrame(render), () => {
  midi.pausePlayback();
});
const midi = new MidiBridge(controller);
let keyboardView = null;
let stageMod = null;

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

function syncDockCssHeight() {
  const dock = document.getElementById("piano-dock");
  if (!dock) return;
  const h = dock.getBoundingClientRect().height || 180;
  document.documentElement.style.setProperty("--dock-total-h", `${Math.round(h)}px`);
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
  dock.addEventListener("click", (event) => event.target.closest("button")?.blur());
  dock.addEventListener("change", (event) => event.target.closest("input,select")?.blur());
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

  profileSelect.addEventListener("change", () => {
    controller.setProfile(profileSelect.value);
    localStorage.setItem(AUDIO_PROFILE_KEY, profileSelect.value);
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
    controller.setVolume(Number(volumeSlider.value));
  });

  stopDemoBtn.addEventListener("click", () => midi.stopDemo());

  controller.on("key:visual", ({ midi: m, velocity, pressed }) => {
    if (!pressed) return;
    noteReadout.textContent = `${midiToNoteName(m)} · 力度 ${Math.round(velocity * 127)}`;
  });

  controller.on("pedal:change", ({ down }) => {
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
  document.getElementById("open-settings-btn").addEventListener("click", () => dialog.showModal());
}

function setupStage() {
  const root = document.getElementById("view-stage");
  root.addEventListener("click", (event) => event.target.closest("button")?.blur());
  root.addEventListener("change", (event) => event.target.closest("input,select")?.blur());
  stageMod = new StageModule({
    rootEl: root,
    midiBridge: midi,
    controller,
    keyboardView,
    notify: showToast,
  });
}

async function loadSamples() {
  localStorage.removeItem("jellyfish_sample_manifest_v1");
  const profileSelect = document.getElementById("dock-audio-profile");
  const savedProfile = localStorage.getItem(AUDIO_PROFILE_KEY);
  if (Array.from(profileSelect.options).some((option) => option.value === savedProfile)) {
    profileSelect.value = savedProfile;
  }
  controller.setProfile(profileSelect.value);

  const response = await fetch("assets/samples/v1/manifest.json");
  if (!response.ok) throw new Error(`采样清单加载失败（HTTP ${response.status}）`);
  await controller.loadLocalSamples(await response.json());
  const { pp, mf, ff, total } = controller.getLoadedLayerSummary();
  if (total > 0 && controller.profile === "steinway_grand") {
    showToast(`🎹 施坦威采样就绪（pp ${pp} · mf ${mf} · ff ${ff}）`);
  }
}

async function bootstrap() {
  const topbar = document.querySelector(".topbar");
  new ResizeObserver(() => {
    const height = topbar.getBoundingClientRect().height;
    document.documentElement.style.setProperty("--topbar-h", `${height}px`);
  }).observe(topbar, { box: "border-box" });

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
        stageMod?.releasePedalPointers();
        stageMod?.syncKeyboardModeUi(mode);
      },
    }
  );
  document.querySelectorAll("[data-dock-kb-mode]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.dockKbMode === keyboardView.viewMode);
  });
  for (const setup of [setupDockControls, setupSettingsDialog, setupStage]) {
    try {
      setup();
    } catch (error) {
      console.error(`${setup.name} 初始化失败`, error);
    }
  }

  if (navigator.audioSession) navigator.audioSession.type = "playback";
  audio.addEventListener("audio:status", ({ detail }) => {
    window.dispatchEvent(new CustomEvent("audio:status", { detail }));
  });
  const resumeAudio = () => controller.ensureRunning();
  for (const type of ["pointerup", "touchend", "click", "keydown"]) {
    window.addEventListener(type, resumeAudio, true);
  }
  const panic = () => {
    keyboardView.releaseAllPointers();
    stageMod?.releasePedalPointers();
    controller.panic();
    midi.pressedKeyCodes.clear();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) panic();
    else resumeAudio();
  });
  window.addEventListener("pagehide", panic);
  window.addEventListener("blur", panic);

  const entry = document.getElementById("audio-entry");
  entry.addEventListener("cancel", (event) => event.preventDefault());
  entry.addEventListener("keydown", (event) => event.stopPropagation());
  entry.addEventListener("keyup", (event) => event.stopPropagation());
  document.getElementById("audio-enter").addEventListener("click", () => {
    controller.enterPerformance();
    entry.close();
  });
  entry.showModal();

  loadSamples().catch((error) => console.error("施坦威采样加载失败", error));
  window.setTimeout(() => keyboardView.centerMiddleC(false), 120);
  syncDockCssHeight();
  await midi.initWebMidi();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

bootstrap();
