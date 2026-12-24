export function bindInstrumentRelease(target, keyboardView, stage) {
  const scope = "#piano-keyboard-mount, #stage-sustain-btn";
  const origins = new Map();
  const capture = { capture: true, passive: true };

  function release(id) {
    origins.delete(id);
    keyboardView.releasePointer(id);
    stage.releasePedalPointer(id);
  }

  target.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" && event.target?.closest?.(scope)) {
      origins.set(event.pointerId, event.target);
    }
  }, capture);

  for (const type of ["pointerup", "pointercancel"]) {
    target.addEventListener(type, event => release(event.pointerId), capture);
  }

  function releaseEndedTouches(event) {
    if (event.touches.length === 0) {
      for (const id of origins.keys()) release(id);
      return;
    }
    // Touch.identifier and PointerEvent.pointerId do not share an identifier space.
    const ended = new Set(Array.from(event.changedTouches, touch => touch.target));
    const remaining = new Set(Array.from(event.touches ?? [], touch => touch.target));
    for (const [id, origin] of origins) {
      // If multiple fingers started on one element, wait until the last one ends.
      if (!ended.has(origin) || remaining.has(origin)) continue;
      release(id);
    }
  }

  for (const type of ["touchend", "touchcancel"]) {
    target.addEventListener(type, releaseEndedTouches, capture);
  }

  return () => origins.clear();
}

function setAudioSession(type) {
  try { if (navigator.audioSession) navigator.audioSession.type = type; }
  catch { /* Input cleanup must still bind if the platform rejects the hint. */ }
}

export function bindLifecycle({ keyboardView, stage, controller, midi }) {
  const resumeAudio = () => {
    if (!document.hidden && controller.needsResume()) controller.ensureRunning();
  };
  for (const type of ["pointerup", "touchend", "click", "keydown"]) {
    window.addEventListener(type, resumeAudio, true);
  }
  const clearTouchOrigins = bindInstrumentRelease(window, keyboardView, stage);
  const panic = () => {
    clearTouchOrigins();
    keyboardView.releaseAllPointers();
    stage.releasePedalPointers();
    controller.panic();
    midi.pressedKeyCodes.clear();
  };
  const background = () => {
    panic();
    controller.suspendForBackground();
    setAudioSession("auto");
    stage.pauseVisualTimers();
    document.body.classList.add("is-backgrounded");
  };
  const foreground = () => {
    if (document.hidden) return;
    document.body.classList.remove("is-backgrounded");
    setAudioSession("playback");
    controller.resumeFromBackground();
    stage.resumeVisualTimers();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) background();
    else foreground();
  });
  window.addEventListener("pagehide", background);
  window.addEventListener("pageshow", foreground);
  window.addEventListener("blur", panic);
  if (document.hidden) background();
  else setAudioSession("playback");

  const entry = document.getElementById("audio-entry");
  entry.addEventListener("cancel", (event) => event.preventDefault());
  entry.addEventListener("keydown", (event) => event.stopPropagation());
  entry.addEventListener("keyup", (event) => event.stopPropagation());
  document.getElementById("audio-enter").addEventListener("click", () => {
    if (document.hidden) return;
    foreground();
    controller.enterPerformance();
    entry.close();
  });
  entry.showModal();

}

export async function loadSamples(controller, showToast, i18n) {
  const response = await fetch("assets/samples/v3-iowa-clean/manifest.json");
  if (!response.ok) throw new Error(`采样清单加载失败（HTTP ${response.status}）`);
  await controller.loadLocalSamples(await response.json());
  const { pp, mf, ff, total } = controller.getLoadedLayerSummary();
  if (total > 0 && controller.profile === "steinway_grand") {
    const msg = i18n
      ? i18n.t("toastSamplesReady", { pp, mf, ff })
      : `🎹 施坦威采样就绪（pp ${pp} · mf ${mf} · ff ${ff}）`;
    showToast(msg);
  }
}
