export function bindLifecycle({ keyboardView, stage, controller, midi }) {
  if (navigator.audioSession) navigator.audioSession.type = "playback";
  const resumeAudio = () => controller.ensureRunning();
  for (const type of ["pointerup", "touchend", "click", "keydown"]) {
    window.addEventListener(type, resumeAudio, true);
  }
  const panic = () => {
    keyboardView.releaseAllPointers();
    stage.releasePedalPointers();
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

}

export async function loadSamples(controller, showToast) {
  const response = await fetch("assets/samples/v1/manifest.json");
  if (!response.ok) throw new Error(`采样清单加载失败（HTTP ${response.status}）`);
  await controller.loadLocalSamples(await response.json());
  const { pp, mf, ff, total } = controller.getLoadedLayerSummary();
  if (total > 0 && controller.profile === "steinway_grand") {
    showToast(`🎹 施坦威采样就绪（pp ${pp} · mf ${mf} · ff ${ff}）`);
  }
}
