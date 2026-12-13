import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_PERFORMANCES, DEMO_STYLES } from "../web/js/core/demo-repertoire.js";
import { createI18n, detectBrowserLang, normalizeLang, SUPPORTED_LANGS } from "../web/js/ui/i18n.js";
import { createPrefs, PREFS_KEY } from "../web/js/ui/prefs.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key),
  };
}

test("detectBrowserLang resolves ja/en/zh in priority order and falls back to zh", () => {
  assert.equal(detectBrowserLang({ languages: ["ja-JP", "en-US"] }), "ja");
  assert.equal(detectBrowserLang({ languages: ["en-GB", "zh-CN"] }), "en");
  assert.equal(detectBrowserLang({ languages: ["zh-TW", "en"] }), "zh");
  assert.equal(detectBrowserLang({ languages: ["fr-FR", "ja"] }), "ja");
  assert.equal(detectBrowserLang({ languages: ["de-DE"] }), "zh");
  assert.equal(detectBrowserLang({ language: "ja" }), "ja");
  assert.equal(detectBrowserLang(null), "zh");
  assert.equal(normalizeLang("JA-jp"), "ja");
  assert.equal(normalizeLang("fr"), undefined);
});

test("all 37 built-in performances and styles have clean zh/ja/en translations", () => {
  const zh = createI18n("zh");
  const ja = createI18n("ja");
  const en = createI18n("en");

  for (const [key, demo] of Object.entries(DEMO_PERFORMANCES)) {
    const jaTitle = ja.demoTitle(key, demo.name);
    const enTitle = en.demoTitle(key, demo.name);
    assert.ok(jaTitle && jaTitle !== demo.name, `missing ja title for ${key}`);
    assert.ok(enTitle && enTitle !== demo.name, `missing en title for ${key}`);
  }

  for (const [styleId, label] of Object.entries(DEMO_STYLES)) {
    assert.ok(zh.styleLabel(styleId, label).length > 0);
    assert.ok(ja.styleLabel(styleId, label).length > 0);
    assert.ok(en.styleLabel(styleId, label).length > 0);
  }

  for (const code of SUPPORTED_LANGS) {
    const i18n = createI18n(code);
    assert.ok(i18n.demoReason("同作曲家").length > 0);
    assert.ok(i18n.demoReason("同流派·印象派").length > 0);
    assert.ok(i18n.demoReason("同气质·水景").length > 0);
    assert.ok(i18n.demoReason("相近流派·浪漫派").length > 0);
    assert.ok(i18n.demoReason("同体裁").length > 0);
    assert.ok(i18n.midiStatus({ code: "disconnected" }).length > 0);
    assert.ok(i18n.midiStatus({ code: "connected", device: "FP-30X" }).includes("FP-30X"));
  }
});

test("prefs keeps lang unset until explicitly changed, then persists override", () => {
  const storage = memoryStorage();
  const first = createPrefs(storage);
  assert.equal(first.get().lang, undefined);

  first.set({ lang: "en" });
  assert.equal(JSON.parse(storage.getItem(PREFS_KEY)).lang, "en");

  // Reload remembers manual preference.
  const reloaded = createPrefs(storage);
  assert.equal(reloaded.get().lang, "en");

  // Invalid language values are ignored.
  reloaded.set({ lang: "fr" });
  assert.equal(reloaded.get().lang, "en");
});
