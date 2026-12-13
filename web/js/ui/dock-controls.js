import { formatNote } from "../core/chord-detector.js";

export function showToast(msg, kind = "normal") {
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

export function setupDockControls({ keyboardView, midi, controller, prefs }) {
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

  profileSelect.addEventListener("change", () => prefs.set({ profile: profileSelect.value }));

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

  keyHintsToggle.addEventListener("change", () => prefs.set({ keyHints: keyHintsToggle.checked }));
  volumeSlider.addEventListener("input", () => prefs.set({ volume: Number(volumeSlider.value) }));

  let last;
  const applyPrefs = (state) => {
    if (state.profile !== last?.profile) {
      profileSelect.value = state.profile;
      controller.setProfile(state.profile);
    }
    if (state.volume !== last?.volume) {
      volumeSlider.value = String(state.volume);
      controller.setVolume(state.volume);
    }
    if (state.keyHints !== last?.keyHints) {
      keyHintsToggle.checked = state.keyHints;
      if (keyboardView.showKeyHints !== state.keyHints) keyboardView.setShowKeyHints(state.keyHints);
    }
    last = state;
  };
  prefs.subscribe(applyPrefs);
  applyPrefs(prefs.get());

  stopDemoBtn.addEventListener("click", () => midi.stopDemo());

  controller.on("key:visual", ({ midi: m, velocity, pressed }) => {
    if (!pressed) return;
    noteReadout.textContent = `${formatNote(m)} · 力度 ${Math.round(velocity * 127)}`;
  });

  controller.on("pedal:change", ({ down }) => {
    pedalReadout.textContent = down ? "Ped. ●" : "Ped. ○";
    pedalReadout.classList.toggle("is-pedal-down", down);
  });

  midi.on("demoState", ({ playing, pending, started, name }) => {
    stopDemoBtn.hidden = !playing && !pending;
    if (started) showToast(`正在示范演奏：${name}`);
  });

  midi.on("status", ({ connected, message }) => {
    const pill = document.getElementById("midi-status-text");
    for (const target of [pill, document.getElementById("settings-midi-status")]) {
      if (!target) continue;
      target.textContent = message;
      target.classList.toggle("is-connected", connected);
    }
    updateOctaveLabel();
  });
}
