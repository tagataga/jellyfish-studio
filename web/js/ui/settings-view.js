export function bindSettings(dialog, prefs, i18n) {
  const controls = [...dialog.querySelectorAll("[data-pref]")];
  document.getElementById("open-settings-btn").addEventListener("click", () => dialog.showModal());
  const apply = state => {
    for (const control of controls) {
      const prefKey = control.dataset.pref;
      const value = prefKey === "lang" ? (state.lang ?? i18n?.getLang()) : state[prefKey];
      if (control.type === "checkbox") control.checked = Boolean(value);
      else if (value !== undefined) control.value = String(value);
    }
  };
  for (const control of controls) {
    control.addEventListener("change", () => {
      const value = control.type === "checkbox" ? control.checked : control.value;
      prefs.set({ [control.dataset.pref]: value });
    });
  }
  apply(prefs.get());
  prefs.subscribe(apply);
}

export function blurToolbar(root) {
  root.addEventListener("click", event => event.target.closest("button")?.blur());
  root.addEventListener("change", event => event.target.closest("input,select")?.blur());
}

export function observeLayout({ topbar, dock, keyboard }, keyboardView) {
  let frame = null;
  let orientationTimer;
  let dimensions = "";
  let lastPortrait = window.innerHeight > window.innerWidth;
  const resetTransientScroll = () => {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    for (const scroller of document.querySelectorAll(".stage-quick-pills, .piano-dock__bar")) {
      scroller.scrollLeft = 0;
    }
  };
  const refresh = () => {
    frame = null;
    const isPortrait = window.innerHeight > window.innerWidth;
    if (isPortrait !== lastPortrait) {
      lastPortrait = isPortrait;
      keyboardView.applyLayout({ preserveCenter: true, save: false });
      resetTransientScroll();
    }
    const bar = topbar.getBoundingClientRect();
    const panel = dock.getBoundingClientRect();
    const keyBounds = keyboard.getBoundingClientRect();
    const dockHeight = Math.round(panel.height || 180);
    const topHeight = Math.round(bar.height);
    const next = [dockHeight, topHeight, panel.width, keyBounds.width, keyBounds.height,
      window.innerWidth, window.innerHeight, keyboardView.viewMode].join(":");
    const dimensionsChanged = next !== dimensions;
    if (dimensionsChanged) {
      dimensions = next;
      document.documentElement.style.setProperty("--dock-total-h", dockHeight + "px");
      document.documentElement.style.setProperty("--topbar-h", topHeight + "px");
    }
    // The keyboard can move in viewport coordinates without changing size.
    keyboardView.refreshGeometry();
    if (dimensionsChanged) window.dispatchEvent(new Event("layout:dock-resized"));
  };
  const queue = () => {
    if (frame === null) frame = window.requestAnimationFrame(refresh);
  };
  const refreshAfterRotation = () => {
    queue();
    window.clearTimeout(orientationTimer);
    // Android / iOS browsers may settle visualViewport and dock metrics after the first orientation event.
    orientationTimer = window.setTimeout(() => {
      keyboardView.applyLayout({ preserveCenter: true, save: false });
      resetTransientScroll();
      queue();
    }, 300);
  };
  const observer = new ResizeObserver(queue);
  for (const item of [topbar, dock, keyboard]) observer.observe(item, { box: "border-box" });
  window.addEventListener("resize", queue);
  window.addEventListener("orientationchange", refreshAfterRotation);
  window.screen.orientation?.addEventListener("change", refreshAfterRotation);
  window.addEventListener("scroll", queue, { capture: true, passive: true });
  window.visualViewport?.addEventListener("scroll", queue, { passive: true });
  window.visualViewport?.addEventListener("resize", queue);
  window.addEventListener("pageshow", queue);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) queue();
  });
  queue();
  return queue;
}
