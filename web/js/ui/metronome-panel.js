import { parseMeter } from "../core/metronome.js";
import { SIGNATURES } from "../core/notation.js";

export function bindMetronome(button, controller, clock, t, redraw) {
  let running = false;
  let toggle;
  let flash;
  function sync() {
    button.classList.toggle("is-active", running);
    if (toggle) toggle.textContent = t(running ? "metroStop" : "metroStart");
  }
  controller.on("metronome:state", state => {
    running = state;
    sync();
    if (!running) delete button.dataset.beat;
  });
  controller.on("metronome:beat", accent => {
    button.dataset.beat = String(accent);
    clearTimeout(flash);
    flash = setTimeout(() => delete button.dataset.beat, 70);
  });

  button.addEventListener("click", () => {
    const dialog = document.createElement("dialog");
    dialog.className = "studio-dialog metro-dialog";
    dialog.setAttribute("aria-label", t("metroTitle"));
    const form = document.createElement("form");
    form.className = "dialog-form";
    dialog.append(form);
    function add(parent, tag, text = "", attrs = {}) {
      const el = document.createElement(tag);
      el.textContent = text;
      Object.assign(el, attrs);
      parent.append(el);
      return el;
    }
    const header = add(form, "div", "", { className: "dialog-head" });
    add(header, "strong", t("metroTitle"));
    const close = add(header, "button", "×", { type: "button", className: "icon-close", title: t("close") });
    close.onclick = () => dialog.close();
    const tempo = add(form, "label", t("metroTempo") + " · ♩ BPM");
    const bpm = add(tempo, "input", "", { id: "metro-bpm", type: "number", min: 30, max: 240,
      value: clock.bpm, required: true, inputMode: "numeric" });
    const meter = add(add(form, "label", t("metroMeter")), "input", "", {
      id: "metro-meter", value: clock.meter, required: true, maxLength: 66, placeholder: "2+2+3/8",
    });
    const presets = add(form, "div", "", { className: "metro-presets" });
    for (const value of ["2/4", "3/4", "4/4", "6/8", "5/8", "7/8"]) {
      const preset = add(presets, "button", value, { type: "button", className: "jf-chip" });
      preset.onclick = () => { meter.value = value; apply(); };
    }
    add(form, "small", t("metroHint"));
    const level = add(form, "label", t("metroVolume"));
    const volume = add(level, "input", "", { id: "metro-volume", type: "range", value: clock.volume });
    const readout = add(level, "output", clock.volume + "%");
    const key = add(add(form, "label", t("metroKey")), "select", "", { id: "metro-key" });
    add(key, "option", t("metroAuto"), { value: "auto" });
    for (const name of Object.keys(SIGNATURES)) {
      add(key, "option", name.replace("b", "♭").replace("#", "♯"), { value: name });
    }
    key.value = clock.key;
    toggle = add(form, "button", "", { id: "metro-toggle", type: "submit", className: "btn btn-primary" });
    sync();

    function apply() {
      meter.setCustomValidity(parseMeter(meter.value) ? "" : t("metroHint"));
      if (bpm.validity.valid) clock.bpm = bpm.valueAsNumber;
      if (meter.validity.valid) clock.meter = meter.value.trim();
      clock.key = key.value;
      clock.volume = volume.valueAsNumber;
      readout.value = clock.volume + "%";
      button.textContent = "♩ " + clock.bpm;
      if (running) controller.setMetronome(clock);
      redraw();
    }
    form.oninput = apply;
    form.noValidate = true;
    form.onsubmit = event => {
      event.preventDefault();
      if (running) controller.setMetronome(null);
      else if (form.reportValidity()) controller.setMetronome(clock);
    };
    dialog.onclose = () => {
      toggle = null;
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
