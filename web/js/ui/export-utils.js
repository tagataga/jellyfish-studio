/**
 * Jellyfish Studio · 纯前端零依赖导出模块
 * 1. 标准 MIDI 文件（SMF Format 0, 480 TPQN, 含精准时间戳、力度 1..127 与 CC64 延音踏板）
 * 2. 高清出版级多页 A4 乐谱 PDF（标准 PDF-1.4 二进制封装，iPad PWA 独立窗口 100% 稳定下载）
 */

import { DEFAULT_CLOCK, parseMeter } from "../core/metronome.js";
import { renderStaffSvg } from "./staff-svg.js";

function timestampSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ==================== 1. 标准 MIDI（.mid）导出 ==================== */

function encodeVarLen(value) {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

function u16be(n) {
  return [(n >> 8) & 0xff, n & 0xff];
}

function u32be(n) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function asciiBytes(str) {
  return Array.from(str, (ch) => ch.charCodeAt(0) & 0x7f);
}

/**
 * @param {Array<{t:number, type:'noteon'|'noteoff'|'pedal', midi?:number, velocity?:number, down?:boolean}>} rawEvents
 */
export function buildMidiBytes(rawEvents, title = "Jellyfish Studio", clock = DEFAULT_CLOCK) {
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) {
    throw new Error("暂无可导出的演奏记录");
  }

  const tpqn = 480;
  const tempoUs = Math.round(60000000 / clock.bpm);
  const ticksPerMs = (tpqn * 1000) / tempoUs;
  const t0 = rawEvents[0].t;

  const sorted = [...rawEvents].sort((a, b) => a.t - b.t);
  const track = [];

  // Track Name Meta Event
  const nameBytes = asciiBytes(title);
  track.push(0x00, 0xff, 0x03, ...encodeVarLen(nameBytes.length), ...nameBytes);
  const { beats, unit } = parseMeter(clock.meter);
  track.push(0, 0xff, 0x58, 4, beats, Math.log2(unit), 24, 8);
  track.push(0x00, 0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff);
  // Program Change -> Acoustic Grand Piano (0)
  track.push(0x00, 0xc0, 0x00);

  let prevTick = 0;
  const openNotes = new Set();

  for (const ev of sorted) {
    const tick = Math.max(prevTick, Math.round((ev.t - t0) * ticksPerMs));
    const delta = tick - prevTick;
    prevTick = tick;

    if (ev.type === "noteon") {
      const midi = Math.max(0, Math.min(127, Number(ev.midi) || 60));
      const vel = Math.max(1, Math.min(127, Math.round((ev.velocity ?? 0.72) * 127)));
      track.push(...encodeVarLen(delta), 0x90, midi, vel);
      openNotes.add(midi);
    } else if (ev.type === "noteoff") {
      const midi = Math.max(0, Math.min(127, Number(ev.midi) || 60));
      track.push(...encodeVarLen(delta), 0x80, midi, 0x40);
      openNotes.delete(midi);
    } else if (ev.type === "pedal") {
      track.push(...encodeVarLen(delta), 0xb0, 0x40, ev.down ? 127 : 0);
    }
  }

  // 自动补全尚未抬起的尾音，避免 DAW 导入后出现无限长音
  let closeDelta = Math.round(450 * ticksPerMs);
  for (const midi of openNotes) {
    track.push(...encodeVarLen(closeDelta), 0x80, midi, 0x40);
    closeDelta = 0;
  }

  // End of Track
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    ...asciiBytes("MThd"),
    ...u32be(6),
    ...u16be(0), // Format 0
    ...u16be(1), // 1 track
    ...u16be(tpqn),
  ];
  const mtrk = [...asciiBytes("MTrk"), ...u32be(track.length), ...track];

  return new Uint8Array([...header, ...mtrk]);
}

export function exportMidiFile(rawEvents, title, clock) {
  const blob = new Blob([buildMidiBytes(rawEvents, title, clock)], { type: "audio/midi" });
  const filename = `jellyfish-live-${timestampSlug()}.mid`;
  triggerBlobDownload(blob, filename);
  return filename;
}

/* ==================== 2. 高清多页 A4 乐谱 PDF 导出 ==================== */

const PRINT_STAFF_SVG_STYLE = `
  .staff-line { stroke: #1f242c; stroke-width: 1.25; }
  .staff-barline { stroke: #15181e; stroke-width: 1.8; }
  .staff-barline--measure { stroke: rgba(21, 24, 30, 0.55); stroke-width: 1.2; }
  .staff-brace { fill: none; stroke: #15181e; stroke-width: 2.3; stroke-linecap: round; }
  .staff-clef-stroke { fill: none; stroke: #15181e; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; }
  .staff-clef-fill { fill: #15181e; }
  .staff-ledger { stroke: #1f242c; stroke-width: 1.35; }
  .staff-stem { stroke: #12151a; stroke-width: 1.7; }
  .staff-notehead { fill: #12151a; }
  .staff-accidental { fill: #12151a; font-family: Georgia, serif; font-size: 23px; font-weight: 600; }
  .staff-active-halo { display: none; }
  .staff-hollow { fill: none; stroke: currentColor; stroke-width: 2.5; }
  .staff-dot { stroke: currentColor; stroke-linecap: round; stroke-width: 4; }
  .staff-meter { font: bold 28px Georgia, serif; }
  .staff-ottava { font: italic bold 13px Georgia, serif; }
  .staff-tie, .staff-extension { fill: none; stroke: currentColor; stroke-width: 1.6; }
  .staff-extension { stroke-dasharray: 4 3; }
`;

function svgToImage(svgEl) {
  return new Promise((resolve, reject) => {
    const clone = svgEl.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
    styleEl.textContent = PRINT_STAFF_SVG_STYLE;
    clone.insertBefore(styleEl, clone.firstChild);

    const xml = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function dataUrlToUint8Array(dataUrl) {
  const b64 = dataUrl.split(",")[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * 将多张 A4 JPEG 页面打包为标准 PDF-1.4 二进制文件（纯前端零外部库）
 */
function buildPdfFromJpegPages(jpegPages) {
  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [0]; // obj 0 free

  const pushBytes = (u8) => {
    chunks.push(u8);
    offset += u8.length;
  };
  const pushStr = (s) => pushBytes(encoder.encode(s));

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  const pageCount = jpegPages.length;
  // 对象编号布局：
  // 1: Catalog, 2: Pages
  // 每页 i (0..pageCount-1):
  //   imgObj     = 3 + i*3
  //   contentObj = 4 + i*3
  //   pageObj    = 5 + i*3
  const pageObjIds = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(5 + i * 3);
  }

  const startObj = (id) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };

  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`);

  // A4 尺寸（pt）：595.28 x 841.89
  const pw = 595.28;
  const ph = 841.89;

  for (let i = 0; i < pageCount; i++) {
    const { bytes, width, height } = jpegPages[i];
    const imgId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const pageId = 5 + i * 3;

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`
    );
    pushBytes(bytes);
    pushStr("\nendstream\nendobj\n");

    const streamText = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im0 Do Q\n`;
    startObj(contentId);
    pushStr(`<< /Length ${streamText.length} >>\nstream\n${streamText}endstream\nendobj\n`);

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  const xrefOffset = offset;
  const totalObjs = 3 + pageCount * 3;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id < totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob(chunks, { type: "application/pdf" });
}

/**
 * 将演奏事件序列排版为高清白底黑字多页 A4 大谱表 PDF 并触发下载
 * @param {Array<{notes: Array, label?: string}>} phraseEvents
 */
export async function exportScorePdfFile(phraseEvents, meta = {}) {
  if (!Array.isArray(phraseEvents) || phraseEvents.length === 0) {
    throw new Error("暂无可导出的五线谱音符");
  }

  const eventsPerSystem = 8;
  const systemsPerPage = 4;
  const systems = [];
  for (let i = 0; i < phraseEvents.length; i += eventsPerSystem) {
    systems.push(phraseEvents.slice(i, i + eventsPerSystem));
  }

  const pageWidth = 1488; // ~180 DPI A4
  const pageHeight = 2104;
  const marginX = 88;
  const totalPages = Math.max(1, Math.ceil(systems.length / systemsPerPage));
  const dateStr = new Date().toLocaleString("zh-CN", { hour12: false });
  const tuning = meta.tuningA4 || 440;

  const scratch = document.createElement("div");
  const jpegPages = [];

  for (let p = 0; p < totalPages; p++) {
    const canvas = document.createElement("canvas");
    canvas.width = pageWidth;
    canvas.height = pageHeight;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    // 页眉（第一页带典雅大标题，后续页简洁页眉）
    ctx.fillStyle = "#161920";
    if (p === 0) {
      ctx.font = "600 44px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText("Jellyfish Studio", pageWidth / 2, 118);

      ctx.fillStyle = "#5b6270";
      ctx.font = "400 22px 'Segoe UI', 'PingFang SC', sans-serif";
      ctx.fillText(
        `Live Transcription  ·  ${dateStr}  ·  A4 = ${tuning} Hz  ·  ♩ = ${meta.bpm}`,
        pageWidth / 2,
        160
      );

      ctx.strokeStyle = "#d5dae2";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(marginX, 190);
      ctx.lineTo(pageWidth - marginX, 190);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#6b7280";
      ctx.font = "italic 22px Georgia, serif";
      ctx.textAlign = "left";
      ctx.fillText("Jellyfish Studio · Live Transcription", marginX, 92);
    }

    const pageSystems = systems.slice(p * systemsPerPage, (p + 1) * systemsPerPage);
    const startY = p === 0 ? 225 : 140;
    const drawW = pageWidth - marginX * 2;

    const rows = pageSystems.map(chunk => {
      renderStaffSvg(scratch, {
        clef: "grand",
        keySig: meta.keySig,
        signature: meta.signature,
        width: 1100,
        fixedSlots: eventsPerSystem,
        events: chunk.map(ev => ({ ...ev, state: "pending" })),
      });
      return scratch.firstChild;
    });
    // Share a scale across the page. Extra ledger lines consume vertical
    // whitespace instead of shrinking one system independently.
    const boxes = rows.map(row => row.viewBox.baseVal);
    const scale = Math.min(drawW / Math.max(...boxes.map(b => b.width)),
      408 * rows.length / boxes.reduce((sum, b) => sum + b.height, 0));
    let y = startY;
    for (const [si, row] of rows.entries()) {
      const img = await svgToImage(row);
      const { width, height } = boxes[si];
      ctx.drawImage(img, (pageWidth - width * scale) / 2, y, width * scale, height * scale);
      y += height * scale + 12;
    }

    // 页脚页码
    ctx.fillStyle = "#7a8190";
    ctx.font = "400 21px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(`— ${p + 1} / ${totalPages} —`, pageWidth / 2, pageHeight - 58);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    jpegPages.push({
      bytes: dataUrlToUint8Array(dataUrl),
      width: pageWidth,
      height: pageHeight,
    });
  }

  const pdfBlob = buildPdfFromJpegPages(jpegPages);
  const filename = `jellyfish-score-${timestampSlug()}.pdf`;
  triggerBlobDownload(pdfBlob, filename);
  return filename;
}
