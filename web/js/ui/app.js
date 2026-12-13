/** Jellyfish Studio composition root. */
import { createPlayer } from "../player-runtime.js";
import { PianoKeyboardView } from "./keyboard-view.js";
import { StageModule } from "./stage-view.js";
import { createPrefs } from "./prefs.js";
import { createI18n, detectBrowserLang } from "./i18n.js";
import { setupDockControls, showToast } from "./dock-controls.js";
import { bindLifecycle, loadSamples } from "./lifecycle.js";
import { bindSettings, blurToolbar, observeLayout } from "./settings-view.js";

const MOUNTS = Object.freeze({
  stage: "#view-stage", dock: "#piano-dock", topbar: ".topbar",
  minimap: "#piano-minimap", keyboard: "#piano-keyboard-mount", settings: "#settings-dialog",
});

async function bootstrap() {
  const mounts = Object.fromEntries(Object.entries(MOUNTS).map(([key, selector]) => [key, document.querySelector(selector)]));
  let storage;
  try { storage = window.localStorage; } catch { /* storage may be disabled */ }
  const defaultZoom = window.innerWidth > window.innerHeight && window.innerWidth >= 820 ? .68 : .25;
  const prefs = createPrefs(storage, { defaultZoom });
  const i18n = createI18n(prefs.get().lang ?? detectBrowserLang());

  const { controller, midi } = createPlayer(render => requestAnimationFrame(render));
  let stage;
  let scheduleLayout;
  const keyboardView = new PianoKeyboardView(mounts.keyboard, midi, {
    minimapEl: mounts.minimap,
    initialPrefs: prefs.get(),
    onPreferenceChange: patch => prefs.set(patch),
    onHeightChange: ({ mode, ratio, visibleWhiteKeys }) => {
      document.getElementById("dock-zoom-slider").value = String(Math.round(ratio * 100));
      document.getElementById("dock-zoom-readout").textContent =
        mode === "dual88" ? "88×2" : i18n.t("dockWhiteKeys", { n: Math.max(7, Math.round(visibleWhiteKeys || 16)) });
      scheduleLayout?.();
    },
    onModeChange: mode => {
      document.querySelectorAll("[data-dock-kb-mode]").forEach(button =>
        button.classList.toggle("is-active", button.dataset.dockKbMode === mode));
      stage?.releasePedalPointers();
      stage?.syncKeyboardModeUi(mode);
    },
  });
  document.querySelectorAll("[data-dock-kb-mode]").forEach(button =>
    button.classList.toggle("is-active", button.dataset.dockKbMode === keyboardView.viewMode));
  stage = new StageModule({ rootEl: mounts.stage, midiBridge: midi, controller, keyboardView, prefs, i18n, notify: showToast });
  blurToolbar(mounts.stage);
  setupDockControls({ keyboardView, midi, controller, prefs, i18n });
  bindSettings(mounts.settings, prefs, i18n);
  prefs.subscribe(state => {
    if (state.lang && state.lang !== i18n.getLang()) i18n.setLang(state.lang);
  });
  i18n.subscribe(() => i18n.applyDocument(document));
  i18n.applyDocument(document);
  scheduleLayout = observeLayout(mounts, keyboardView);
  bindLifecycle({ keyboardView, stage, controller, midi });
  loadSamples(controller, showToast, i18n).catch(error => console.error("施坦威采样加载失败", error));
  window.setTimeout(() => keyboardView.centerMiddleC(false), 120);
  await midi.initWebMidi();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
bootstrap();
