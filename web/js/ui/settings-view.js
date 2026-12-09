export function bindSettings(dialog, prefs) {
  const toggles = [...dialog.querySelectorAll("input[data-pref]")];
  document.getElementById("open-settings-btn").addEventListener("click", () => dialog.showModal());
  const apply = state => {
    for (const toggle of toggles) toggle.checked = state[toggle.dataset.pref];
  };
  for (const toggle of toggles) toggle.addEventListener("change", () => {
    prefs.set({ [toggle.dataset.pref]: toggle.checked });
  });
  apply(prefs.get());
  prefs.subscribe(apply);
}

export function blurToolbar(root) {
  root.addEventListener("click", event => event.target.closest("button")?.blur());
  root.addEventListener("change", event => event.target.closest("input,select")?.blur());
}

export function observeLayout({ topbar, dock, keyboard }, keyboardView) {
  let frame = null;
  let dimensions = "";
  const refresh = () => {
    frame = null;
    const bar = topbar.getBoundingClientRect();
    const panel = dock.getBoundingClientRect();
    const keyBounds = keyboard.getBoundingClientRect();
    const dockHeight = Math.round(panel.height || 180);
    const topHeight = Math.round(bar.height);
    const next = [dockHeight, topHeight, panel.width, keyBounds.width, keyBounds.height,
      window.innerWidth, window.innerHeight, keyboardView.viewMode].join(":");
    if (next === dimensions) return;
    dimensions = next;
    document.documentElement.style.setProperty("--dock-total-h", dockHeight + "px");
    document.documentElement.style.setProperty("--topbar-h", topHeight + "px");
    keyboardView.refreshGeometry();
    window.dispatchEvent(new Event("layout:dock-resized"));
  };
  const queue = () => {
    if (frame === null) frame = window.requestAnimationFrame(refresh);
  };
  const observer = new ResizeObserver(queue);
  for (const item of [topbar, dock, keyboard]) observer.observe(item, { box: "border-box" });
  window.addEventListener("resize", queue);
  queue();
  return queue;
}
