<div align="center">

# Jellyfish Studio

**Minimalist 88-Key Steinway Web Piano Stage · PDF Score Stand · Offline-First PWA**

**零构建、纯原生 Web 技术打造的 88 键施坦威钢琴演奏台与 PDF 乐谱架**

[**🎹 Launch Live Studio / 立即打开在线演奏台 →**](https://jellyfish-piano-studio.pages.dev/)

`Web Audio · Web MIDI` &nbsp;·&nbsp; `88-Key Steinway B Samples` &nbsp;·&nbsp; `Offline PWA` &nbsp;·&nbsp; `Zero Build` &nbsp;·&nbsp; `MITNC-1.0 License`

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

</div>

---

## ✨ Highlights / 核心特性

- **🎹 Authentic 88-Key Steinway Sound Bank（88 键施坦威实录采样）**
  - Powered by the verified **University of Iowa Steinway B** stereo sample bank (146 44.1 kHz stereo MP3s across `pp` / `mf` / `ff` velocity layers), plus 3 expressive built-in synth voices (*Grand Warm*, *Upright Intimate*, *Bright Concert*).
  - Full **sustain & half-pedal** physics, Web MIDI hardware plug-and-play (tested with Roland FP-30X & standard USB/BLE MIDI controllers), and QWERTY keyboard octave mapping.
- **📐 Dual-Tier 88 & 1:1 Proportional Zoom Keyboard（双排全键盘与真琴等比例缩放）**
  - Seamlessly switch between **Dual-Tier 88 Keys** (full A0–C8 range on a single screen) and **Proportional 1:1 Zoom** (true acoustic key aspect ratio with smooth slider scaling, multi-touch glissando, and orientation-aware layout for iPad Pro & desktop).
- **📖 Integrated PDF Score Stand（内置 PDF 乐谱架）**
  - Load local PDF sheet music directly in the browser via bundled **PDF.js** — zero cloud uploads; your scores stay 100% on your device.
- **🎼 Real-Time Notation, Chord Detection & Export（实时记谱、和弦识别与导出）**
  - Live grand-staff SVG rendering, real-time chord recognition, 37 classical performances from the **ASAP Dataset** with style filters and offline recommendations, local `.mid` playback, and instant **MIDI / PDF export**.
- **📴 Offline-First & Local-First PWA（离线可用 · 隐私优先）**
  - Installable on **iPadOS / iOS / Desktop** home screen with Service Worker asset caching (`jf-shell-*`). Once cached on first launch, plays completely offline with zero telemetry and zero server-side storage.

---

## 🏗️ Architecture & Stack / 技术架构

- **Zero-Framework Frontend**: Pure ES Modules (`web/js/core/*` + `web/js/ui/*`), custom CSS (`web/css/studio.css`), Web Audio API, Web MIDI API, and SVG staff engine — zero runtime bundler overhead.
- **Static Edge Hosting**: Deployed directly from `web/` to **Cloudflare Pages** (`https://jellyfish-piano-studio.pages.dev/`) with immutable asset caching headers (`web/_headers`).

---

## 🚀 Local Development / 本地运行

Start a local static server from the repository root:

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory web
```

Open `http://localhost:8765/` and click **「轻触进入演奏台」** (*Tap to Enter Stage*).

> **Tip**: Keep the network connected on your first visit until the Service Worker finishes caching the app shell, demo MIDIs, and all 146 stereo piano samples. Note that plain LAN HTTP does not satisfy iPad Home Screen PWA offline requirements — use HTTPS (or the live Cloudflare Pages deployment) for full offline verification.

### Automated Verification（开发验证，非站点构建步骤）

```sh
npm ci
npx playwright install
node --test tests/
node scripts/smoke.mjs --browser chromium
node scripts/smoke.mjs --browser firefox
node scripts/smoke.mjs --browser webkit
node scripts/ui-budget.mjs
```

---

## ☁️ Cloudflare Pages Deployment / 部署说明

Only verified static assets inside `web/` are published:

- **Root directory**: Repository root (`/`) · **Framework preset**: `None` · **Build command**: *(empty)* · **Output directory**: `web`
- Set `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` in Cloudflare Pages environment variables; do not run repository test scripts as build steps.
- `web/_headers` is served alongside static assets. Piano samples and demo MIDIs use long-lived immutable caching — changing any asset requires updating its URL, manifest/references, and Service Worker cache generation (`jf-shell-*`).
- Review [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) before publishing; never include local staging previews, personal scores, or scratch caches.
- After deployment, verify the live URL with:
  ```sh
  node scripts/check-deploy.mjs --url https://jellyfish-piano-studio.pages.dev
  node scripts/smoke.mjs --url https://jellyfish-piano-studio.pages.dev
  ```

---

## 📄 Licenses & Credits / 许可与致谢

- **Code**: Released under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE).
- **Third-Party Assets**: See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for attribution and license terms covering the **University of Iowa Musical Instrument Samples** (Steinway B), **ASAP Dataset** demo MIDIs (`CC BY-NC-SA 4.0`), and **PDF.js** (`Apache-2.0`). User-imported local PDFs and MIDI files remain under their respective owners' rights.
