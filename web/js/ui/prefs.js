export const PREFS_KEY = "jf_prefs_v1";

const LEGACY = [["mode", "jellyfish_keyboard_mode_v1"], ["zoom", "jellyfish_keyboard_zoom_v1"], ["profile", "jellyfish_audio_profile_v1"]];
const MODES = new Set(["zoom", "dual88"]);
const PROFILES = new Set(["steinway_grand", "grand_warm", "upright_intimate", "bright_concert"]);
const SPACES = new Set(["dry", "salon", "hall"]);
const LANGS = new Set(["zh", "ja", "en"]);
const BOOL_KEYS = ["keyHints", "glissando", "leverVelocity", "splitKey", "gestureLock", "velocityHints"];
const KNOWN_KEYS = ["profile", "volume", "zoom", "mode", "keyStyle", "tuning", "space", "lang", ...BOOL_KEYS];

function defaults(defaultZoom) {
  return {
    profile: "steinway_grand",
    volume: 0.82,
    zoom: defaultZoom,
    mode: "zoom",
    keyStyle: "classic",
    keyHints: false,
    glissando: true,
    leverVelocity: true,
    splitKey: true,
    gestureLock: true,
    tuning: 440,
    space: "salon",
    velocityHints: false,
  };
}

function validate(key, value) {
  if (key === "volume" || key === "zoom") {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    return Math.min(1, Math.max(0, value));
  }
  if (key === "tuning") return (value === 440 || value === 442) ? value : undefined;
  if (key === "mode") return MODES.has(value) ? value : undefined;
  if (key === "keyStyle") return value === "concert" ? "concert" : "classic";
  if (key === "profile") return PROFILES.has(value) ? value : undefined;
  if (key === "space") return SPACES.has(value) ? value : undefined;
  if (key === "lang") return LANGS.has(value) ? value : undefined;
  return typeof value === "boolean" ? value : undefined;
}

export function createPrefs(storage, { defaultZoom = 0.25 } = {}) {
  const state = defaults(defaultZoom);
  const listeners = new Set();
  const pendingLegacy = new Set();

  function persist() {
    try {
      storage.setItem(PREFS_KEY, JSON.stringify(state));
    } catch {
      return;
    }
    for (const key of pendingLegacy) {
      try {
        storage.removeItem(key);
        pendingLegacy.delete(key);
      } catch {
        // A later successful write may complete the cleanup.
      }
    }
  }

  try {
    const raw = storage.getItem(PREFS_KEY);
    if (raw === null) {
      for (const [key, legacyKey] of LEGACY) {
        const previous = storage.getItem(legacyKey);
        if (previous === null) continue;
        pendingLegacy.add(legacyKey);
        // The old zoom slider stored a numeric string, unlike canonical JSON.
        const value = validate(key, key === "zoom" ? (previous.trim() === "" ? NaN : Number(previous)) : previous);
        if (value !== undefined) state[key] = value;
      }
      if (pendingLegacy.size > 0) persist();
    } else {
      const canonical = JSON.parse(raw);
      if (canonical && typeof canonical === "object" && !Array.isArray(canonical)) {
        for (const key of KNOWN_KEYS) {
          const value = validate(key, canonical[key]);
          if (value !== undefined) state[key] = value;
        }
      }
    }
  } catch {
    // Disabled storage or corrupt canonical JSON: safe in-memory defaults.
  }

  function get() {
    return { ...state };
  }

  function set(patch) {
    if (patch !== null && typeof patch === "object") {
      for (const key of KNOWN_KEYS) {
        if (!Object.hasOwn(patch, key)) continue;
        const value = validate(key, patch[key]);
        if (value === undefined) continue;
        state[key] = value;
      }
    }
    persist();
    const snapshot = get();
    for (const listener of Array.from(listeners)) listener(snapshot);
    return snapshot;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { get, set, subscribe };
}
