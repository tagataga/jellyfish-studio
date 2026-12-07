/**
 * FP-30X Piano Studio · Android 移动伴侣离线核心（PWA）
 * - 完全离线存储（localStorage）+ 自适应弱点识谱特训（单手音名速答 / 触控大琴键 / Android Web MIDI）
 * - 车尔尼 849 与古典小曲手账随身记录
 * - 双通道同步：局域网一键双向合并（/api/sync/merge）+ Google Drive 快照文件（fp30x-sync.json）导入/导出
 */

import { PianoAudioEngine, midiToNoteName } from "./audio-engine.js";
import { KEY_SIGNATURES, renderStaffSvg } from "./staff-svg.js";
import { RouletteModule } from "./roulette-module.js";

const STORE_KEY = "fp30x_mobile_store_v1";
const BASE_PATH = window.location.pathname.startsWith("/piano") ? "/piano" : "";
const DEFAULT_SERVER_BASE = `${window.location.origin}${BASE_PATH}`;

const LETTER_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const BLACK_SET = new Set([1, 3, 6, 8, 10]);

const STATUS_META = {
  new: { label: "新曲识谱", cls: "st-new" },
  hands_separate: { label: "分手打磨", cls: "st-hs" },
  tempo_building: { label: "提速中", cls: "st-tempo" },
  mastered: { label: "已掌握", cls: "st-mastered" },
};

// 首次纯离线启动时的轻量内置种子（首次联网同步后会自动被电脑端全量目录覆盖合并）
const FALLBACK_PIECES = [
  { client_uid: "piece:Czerny Op.849 No.1|Carl Czerny", title: "Czerny Op.849 No.1", composer: "Carl Czerny", category: "czerny849", key_signature: "C 大调", status: "new", current_bpm: 0, target_bpm: 116, last_measure: "", notes: "右手顺畅五指音阶跑动", total_minutes: 0, updated_at: "2026-01-01T00:00:00" },
  { client_uid: "piece:Czerny Op.849 No.12|Carl Czerny", title: "Czerny Op.849 No.12", composer: "Carl Czerny", category: "czerny849", key_signature: "C 大调", status: "new", current_bpm: 0, target_bpm: 116, last_measure: "", notes: "右手快速重复音与轮指均匀度", total_minutes: 0, updated_at: "2026-01-01T00:00:00" },
  { client_uid: "piece:C 大调小前奏曲 BWV 939|J. S. Bach", title: "C 大调小前奏曲 BWV 939", composer: "J. S. Bach", category: "classical_mini", key_signature: "C 大调", status: "new", current_bpm: 0, target_bpm: 92, last_measure: "", notes: "两声部线条听辨与热身", total_minutes: 0, updated_at: "2026-01-01T00:00:00" },
];

function makeUid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `m-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function nowIso() {
  return new Date().toISOString().slice(0, 19);
}

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function noteToMidi(letter, octave, acc = "") {
  let semi = LETTER_SEMITONE[letter];
  if (acc === "#") semi += 1;
  if (acc === "b") semi -= 1;
  return (octave + 1) * 12 + semi;
}

function keyAccFor(keySig, letter) {
  const info = KEY_SIGNATURES[keySig];
  if (!info || !info.type) return "";
  return info.accidentals.includes(letter) ? info.type : "";
}

function buildPool(list, clef, keySig = "C") {
  return list.map(([letter, octave]) => {
    const acc = keyAccFor(keySig, letter);
    const midi = noteToMidi(letter, octave, acc);
    const label = `${letter}${acc}${octave}`;
    return {
      promptId: `${clef}:${keySig}:${label}`,
      clef,
      keySig,
      noteLabel: label,
      letter,
      accidental: acc,
      midiNotes: [midi],
      events: [{ notes: [{ letter, octave, accidental: "", clef, midi }], state: "active" }],
    };
  });
}

const TREBLE_BASIC = [["C", 4], ["D", 4], ["E", 4], ["F", 4], ["G", 4], ["A", 4], ["B", 4], ["C", 5], ["D", 5], ["E", 5], ["F", 5], ["G", 5]];
const BASS_BASIC = [["F", 2], ["G", 2], ["A", 2], ["B", 2], ["C", 3], ["D", 3], ["E", 3], ["F", 3], ["G", 3], ["A", 3], ["B", 3], ["C", 4]];
const TREBLE_LEDGER = [["G", 3], ["A", 3], ["B", 3], ["C", 4], ["G", 5], ["A", 5], ["B", 5], ["C", 6], ["D", 6], ["E", 6]];
const BASS_LEDGER = [["C", 2], ["D", 2], ["E", 2], ["F", 2], ["B", 3], ["C", 4], ["D", 4], ["E", 4], ["F", 4]];
const LEVEL4_KEYS = ["G", "D", "A", "F", "Bb", "Eb"];

function buildLevel5Mobile() {
  // 手机竖屏精选 3 音短句与双音，方便单手/双手流畅跟弹
  return [
    {
      promptId: "phrase:treble:C4-E4-G4-C5",
      clef: "treble",
      keySig: "C",
      noteLabel: "C 分解琶音",
      midiNotes: [60, 64, 67, 72],
      events: [
        { notes: [{ letter: "C", octave: 4, accidental: "", clef: "treble", midi: 60 }], state: "active" },
        { notes: [{ letter: "E", octave: 4, accidental: "", clef: "treble", midi: 64 }], state: "pending" },
        { notes: [{ letter: "G", octave: 4, accidental: "", clef: "treble", midi: 67 }], state: "pending" },
        { notes: [{ letter: "C", octave: 5, accidental: "", clef: "treble", midi: 72 }], state: "pending" },
      ],
    },
    {
      promptId: "phrase:bass:C3-E3-G3-E3",
      clef: "bass",
      keySig: "C",
      noteLabel: "阿尔贝蒂低音",
      midiNotes: [48, 55, 52, 55],
      events: [
        { notes: [{ letter: "C", octave: 3, accidental: "", clef: "bass", midi: 48 }], state: "active" },
        { notes: [{ letter: "G", octave: 3, accidental: "", clef: "bass", midi: 55 }], state: "pending" },
        { notes: [{ letter: "E", octave: 3, accidental: "", clef: "bass", midi: 52 }], state: "pending" },
        { notes: [{ letter: "G", octave: 3, accidental: "", clef: "bass", midi: 55 }], state: "pending" },
      ],
    },
    {
      promptId: "phrase:treble:G:G4-A4-B4-F#4",
      clef: "treble",
      keySig: "G",
      noteLabel: "G 大调短句",
      midiNotes: [67, 69, 71, 66],
      events: [
        { notes: [{ letter: "G", octave: 4, accidental: "", clef: "treble", midi: 67 }], state: "active" },
        { notes: [{ letter: "A", octave: 4, accidental: "", clef: "treble", midi: 69 }], state: "pending" },
        { notes: [{ letter: "B", octave: 4, accidental: "", clef: "treble", midi: 71 }], state: "pending" },
        { notes: [{ letter: "F", octave: 4, accidental: "", clef: "treble", midi: 66 }], state: "pending" },
      ],
    },
  ];
}

// ---------------- 本地离线存储引擎 ----------------
function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        serverUrl: parsed.serverUrl || DEFAULT_SERVER_BASE,
        lastSyncAt: parsed.lastSyncAt || "",
        pieces: Array.isArray(parsed.pieces) && parsed.pieces.length ? parsed.pieces : FALLBACK_PIECES,
        practiceLogs: Array.isArray(parsed.practiceLogs) ? parsed.practiceLogs : [],
        quizAttempts: Array.isArray(parsed.quizAttempts) ? parsed.quizAttempts : [],
        scores: Array.isArray(parsed.scores) ? parsed.scores : [],
        dirtyPieceUids: Array.isArray(parsed.dirtyPieceUids) ? parsed.dirtyPieceUids : [],
        pendingLogs: Array.isArray(parsed.pendingLogs) ? parsed.pendingLogs : [],
        pendingAttempts: Array.isArray(parsed.pendingAttempts) ? parsed.pendingAttempts : [],
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return {
    serverUrl: DEFAULT_SERVER_BASE,
    lastSyncAt: "",
    pieces: FALLBACK_PIECES,
    practiceLogs: [],
    quizAttempts: [],
    scores: [],
    dirtyPieceUids: [],
    pendingLogs: [],
    pendingAttempts: [],
  };
}

let store = loadStore();
function saveStore() {
  try {
    // 控制 localStorage 体积，保留最近 2000 条已同步识谱记录用于离线热力与权重
    if (store.quizAttempts.length > 2200) {
      store.quizAttempts = store.quizAttempts.slice(-2000);
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota error
  }
  updateSyncIndicators();
}

function toast(msg, kind = "normal") {
  const host = document.getElementById("m-toast-host");
  const el = document.createElement("div");
  el.className = `m-toast m-toast--${kind}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2400);
}

// ---------------- 本地统计与弱点权重计算 ----------------
function computeLocalQuizStats() {
  const map = new Map();
  let total = 0;
  let correct = 0;
  let bassCnt = 0;
  let bassMs = 0;

  for (const a of store.quizAttempts) {
    total += 1;
    if (a.correct) correct += 1;
    if (a.clef === "bass") {
      bassCnt += 1;
      bassMs += a.reaction_ms || 1000;
    }
    const prev = map.get(a.prompt_id) || { attempts: 0, correct: 0, sumMs: 0 };
    prev.attempts += 1;
    prev.correct += a.correct ? 1 : 0;
    prev.sumMs += a.reaction_ms || 1000;
    map.set(a.prompt_id, prev);
  }

  const weights = new Map();
  for (const [pid, v] of map.entries()) {
    const errRate = 1 - v.correct / v.attempts;
    const avgMs = v.sumMs / v.attempts;
    const speedPen = Math.min(1.5, Math.max(0, (avgMs - 900) / 1800));
    weights.set(pid, 1 + errRate * 3.5 + speedPen * 2);
  }

  return {
    total,
    accuracy: total ? Math.round((correct / total) * 100) : 0,
    bassAvgMs: bassCnt ? Math.round(bassMs / bassCnt) : 0,
    weights,
  };
}

function computeLocalStreak() {
  const activeDates = new Set();
  for (const l of store.practiceLogs) {
    if (l.practiced_on) activeDates.add(l.practiced_on);
  }
  for (const a of store.quizAttempts) {
    if (a.created_at) activeDates.add(a.created_at.slice(0, 10));
  }
  let streak = 0;
  const cursor = new Date();
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!activeDates.has(fmt(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (activeDates.has(fmt(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// ---------------- 音频与状态 ----------------
const audio = new PianoAudioEngine();
let activeTab = "quiz";
let quizLevel = 2;
let inputMode = "names"; // names | piano
let selectedAcc = ""; // '' | '#' | 'b'
let pianoBaseOctave = 2; // 两八度起始 C2..B3 / C3..B4 / C4..B5
let currentPrompt = null;
let stepIdx = 0;
let startedAt = 0;
let lockInput = false;
let streak = 0;
let sessionTotal = 0;
let sessionCorrect = 0;
let sprintActive = false;
let sprintSec = 180;
let sprintTimer = null;

let memFilter = "all";
let memSearch = "";
let deferredInstallPrompt = null;

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".m-panel").forEach((p) => {
    p.hidden = p.id !== `m-tab-${tab}`;
  });
  document.querySelectorAll(".m-nav-item").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.tab === tab);
  });
  if (tab === "memory") renderPieceList();
  if (tab === "scores") renderScoreList();
  if (tab === "roulette") {
    ensureMobileRoulette();
    mobileRoulette?.loadHistory();
  }
  if (tab === "sync") updateSyncIndicators();
}

let mobileRoulette = null;
function ensureMobileRoulette() {
  if (mobileRoulette) return;
  const el = document.getElementById("m-tab-roulette");
  if (!el) return;
  mobileRoulette = new RouletteModule({
    rootEl: el,
    apiBase: (store.serverUrl || DEFAULT_SERVER_BASE).replace(/\/+$/, ""),
    compact: true,
    onPiecesUpdated: (pieces) => {
      if (Array.isArray(pieces) && pieces.length) {
        store.pieces = pieces;
        saveStore();
      }
    },
    notify: (msg) => toast(msg),
  });
  mobileRoulette.mount();
}

// ---------------- 识谱模块 ----------------
function getPool() {
  if (quizLevel === 1) return buildPool(TREBLE_BASIC, "treble", "C");
  if (quizLevel === 2) return buildPool(BASS_BASIC, "bass", "C");
  if (quizLevel === 3) return [...buildPool(TREBLE_LEDGER, "treble", "C"), ...buildPool(BASS_LEDGER, "bass", "C")];
  if (quizLevel === 4) {
    const out = [];
    for (const ks of LEVEL4_KEYS) {
      out.push(...buildPool(TREBLE_BASIC.slice(0, 9), "treble", ks));
      out.push(...buildPool(BASS_BASIC.slice(2, 11), "bass", ks));
    }
    return out;
  }
  return buildLevel5Mobile();
}

function nextQuestion() {
  const pool = getPool();
  const prevId = currentPrompt?.promptId;
  const cands = pool.length > 1 ? pool.filter((p) => p.promptId !== prevId) : pool;
  const { weights } = computeLocalQuizStats();

  const wArr = cands.map((p) => weights.get(p.promptId) ?? 1.6);
  const sum = wArr.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum;
  let chosen = cands[0];
  for (let i = 0; i < cands.length; i++) {
    r -= wArr[i];
    if (r <= 0) {
      chosen = cands[i];
      break;
    }
  }

  currentPrompt = {
    ...chosen,
    events: chosen.events.map((ev, i) => ({
      notes: ev.notes.map((n) => ({ ...n })),
      state: i === 0 ? "active" : "pending",
    })),
  };
  stepIdx = 0;
  lockInput = false;
  startedAt = performance.now();

  // 智能对齐触控琴键八度，方便竖屏直接按到目标音
  const targetMidi = currentPrompt.events[0].notes[0].midi;
  if (targetMidi < 48) setPianoOctave(2);
  else if (targetMidi < 60) setPianoOctave(3);
  else setPianoOctave(4);

  const clefLabel = currentPrompt.clef === "bass" ? "低音谱表" : "高音谱表";
  const keyLabel = KEY_SIGNATURES[currentPrompt.keySig]?.label || "C 大调";
  document.getElementById("m-quiz-key").textContent = `${clefLabel} · ${keyLabel}`;
  setFeedback("按下音名或琴键作答", "idle");
  redrawStaff();
}

function redrawStaff() {
  if (!currentPrompt) return;
  renderStaffSvg(document.getElementById("m-staff-canvas"), {
    clef: currentPrompt.clef,
    keySig: currentPrompt.keySig,
    events: currentPrompt.events,
    showGuideHints: false,
  });
}

function setFeedback(text, state) {
  const el = document.getElementById("m-quiz-feedback");
  el.textContent = text;
  el.dataset.state = state;
}

function recordAttempt(correct, reactionMs, source) {
  const att = {
    client_uid: makeUid(),
    level: quizLevel,
    clef: currentPrompt.clef,
    key_sig: currentPrompt.keySig,
    prompt_id: currentPrompt.promptId,
    midi_notes: currentPrompt.midiNotes,
    note_label: currentPrompt.noteLabel,
    correct: correct ? 1 : 0,
    reaction_ms: Math.max(80, Math.min(60000, Math.round(reactionMs))),
    input_source: source,
    created_at: nowIso(),
  };
  store.quizAttempts.push(att);
  store.pendingAttempts.push(att);
  saveStore();
  renderQuizMiniStats();
}

function evaluateAnswer({ midi = null, letter = null, acc = "", source = "mobile", buttonEl = null }) {
  if (!currentPrompt || lockInput) return;
  const curEv = currentPrompt.events[stepIdx];
  const targetNote = curEv.notes[0];
  const expectedAcc = keyAccFor(currentPrompt.keySig, targetNote.letter);
  const expectedMidi = targetNote.midi;

  let isHit = false;
  let playMidi = expectedMidi;
  if (midi !== null) {
    isHit = midi === expectedMidi;
    playMidi = midi;
  } else if (letter !== null) {
    // 单手音名模式：检查音高类别（允许等音异名，如 F# == Gb）
    const guessedPc = (LETTER_SEMITONE[letter] + (acc === "#" ? 1 : acc === "b" ? -1 : 0) + 12) % 12;
    isHit = guessedPc === expectedMidi % 12;
    playMidi = isHit ? expectedMidi : noteToMidi(letter, targetNote.octave, acc);
  }

  audio.noteOn(playMidi, 0.75);
  setTimeout(() => audio.noteOff(playMidi), 360);

  if (!isHit) {
    streak = 0;
    sessionTotal += 1;
    document.getElementById("m-quiz-streak").textContent = "连击 0";
    curEv.state = "wrong";
    redrawStaff();
    audio.playFeedback("wrong");
    flashEl(buttonEl, "is-wrong");
    const hint = midi !== null ? midiToNoteName(midi) : `${letter}${acc}`;
    setFeedback(`按了 ${hint}，再看一眼调号与谱位`, "wrong");
    recordAttempt(false, performance.now() - startedAt, source);
    setTimeout(() => {
      if (curEv.state === "wrong") {
        curEv.state = "active";
        redrawStaff();
      }
    }, 300);
    return;
  }

  curEv.state = "correct";
  redrawStaff();
  flashEl(buttonEl, "is-correct");

  if (stepIdx < currentPrompt.events.length - 1) {
    stepIdx += 1;
    currentPrompt.events[stepIdx].state = "active";
    redrawStaff();
    return;
  }

  const ms = Math.round(performance.now() - startedAt);
  lockInput = true;
  streak += 1;
  sessionTotal += 1;
  sessionCorrect += 1;
  document.getElementById("m-quiz-streak").textContent = `连击 ${streak}`;
  document.getElementById("m-stat-last").textContent = `${ms} ms`;
  audio.playFeedback("correct");
  setFeedback(`命中 ${currentPrompt.noteLabel} · ${ms} ms`, "correct");
  recordAttempt(true, ms, source);

  // 单手速答命中后自动把升降号复位为还原，减少连刷误按
  if (selectedAcc !== "") {
    selectedAcc = "";
    document.querySelectorAll(".m-acc-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.acc === ""));
  }

  setTimeout(() => {
    if (activeTab === "quiz") nextQuestion();
  }, 300);
}

function flashEl(el, cls) {
  if (!el) return;
  el.classList.remove("is-correct", "is-wrong");
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 280);
}

function renderQuizMiniStats() {
  const s = computeLocalQuizStats();
  document.getElementById("m-stat-bass").textContent = s.bassAvgMs ? `${s.bassAvgMs} ms` : "—";
  document.getElementById("m-stat-acc").textContent = s.total ? `${s.accuracy}%` : "—";
}

function setPianoOctave(baseOct) {
  pianoBaseOctave = Math.max(1, Math.min(5, baseOct));
  document.getElementById("m-oct-label").textContent = `C${pianoBaseOctave} – B${pianoBaseOctave + 1}`;
  renderMobilePiano();
}

function renderMobilePiano() {
  const wrap = document.getElementById("m-piano-keys");
  wrap.innerHTML = "";
  const startMidi = (pianoBaseOctave + 1) * 12; // C of baseOct
  const endMidi = startMidi + 23; // 2 octaves (14 white keys)
  const whites = [];
  for (let m = startMidi; m <= endMidi; m++) {
    if (!BLACK_SET.has(m % 12)) whites.push(m);
  }
  const wPct = 100 / whites.length;
  const idxMap = new Map(whites.map((m, i) => [m, i]));

  for (const m of whites) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mp-key mp-key--white";
    btn.style.left = `${idxMap.get(m) * wPct}%`;
    btn.style.width = `${wPct}%`;
    btn.textContent = m % 12 === 0 ? midiToNoteName(m) : "";
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      evaluateAnswer({ midi: m, source: "mobile_piano", buttonEl: btn });
    });
    wrap.appendChild(btn);
  }

  for (let m = startMidi; m <= endMidi; m++) {
    if (!BLACK_SET.has(m % 12)) continue;
    const prevIdx = idxMap.get(m - 1);
    if (prevIdx === undefined) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mp-key mp-key--black";
    const bw = wPct * 0.66;
    btn.style.left = `${(prevIdx + 1) * wPct - bw / 2}%`;
    btn.style.width = `${bw}%`;
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      evaluateAnswer({ midi: m, source: "mobile_piano", buttonEl: btn });
    });
    wrap.appendChild(btn);
  }
}

function toggleSprint() {
  const btn = document.getElementById("m-sprint-btn");
  const clock = document.getElementById("m-quiz-clock");
  if (sprintActive) {
    finishSprint(false);
    return;
  }
  sprintActive = true;
  sprintSec = 180;
  sessionTotal = 0;
  sessionCorrect = 0;
  streak = 0;
  btn.textContent = "结束打卡";
  clock.hidden = false;
  updateClock();
  clearInterval(sprintTimer);
  sprintTimer = setInterval(() => {
    sprintSec -= 1;
    updateClock();
    if (sprintSec <= 0) finishSprint(true);
  }, 1000);
}

function updateClock() {
  const mm = String(Math.floor(sprintSec / 60)).padStart(2, "0");
  const ss = String(sprintSec % 60).padStart(2, "0");
  document.getElementById("m-quiz-clock").textContent = `${mm}:${ss}`;
}

function finishSprint(full) {
  clearInterval(sprintTimer);
  sprintActive = false;
  document.getElementById("m-sprint-btn").textContent = "3 分钟打卡";
  document.getElementById("m-quiz-clock").hidden = true;
  if (sessionTotal > 0 || full) {
    const mins = full ? 3 : Math.max(1, Math.round((180 - sprintSec) / 60));
    const acc = sessionTotal ? Math.round((sessionCorrect / sessionTotal) * 100) : 0;
    const log = {
      client_uid: makeUid(),
      piece_uid: null,
      log_type: "quiz",
      duration_minutes: mins,
      bpm: null,
      stopped_at: "",
      memo: `手机端 Lv.${quizLevel} 识谱：${sessionCorrect}/${sessionTotal} 题（${acc}%）`,
      practiced_on: todayStr(),
      created_at: nowIso(),
    };
    store.practiceLogs.unshift(log);
    store.pendingLogs.push(log);
    saveStore();
    toast("已记入本地打卡，同步后合并到电脑");
  }
}

// ---------------- 练琴手账模块 ----------------
function renderPieceList() {
  const listEl = document.getElementById("m-piece-list");
  const q = memSearch.toLowerCase();
  const items = store.pieces.filter((p) => {
    if (memFilter === "active" && p.status !== "hands_separate" && p.status !== "tempo_building") return false;
    if ((memFilter === "czerny849" || memFilter === "classical_mini") && p.category !== memFilter) return false;
    if (q && !`${p.title} ${p.composer} ${p.key_signature} ${p.notes}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (items.length === 0) {
    listEl.innerHTML = `<p class="m-sub">没有匹配的曲目。</p>`;
    return;
  }

  listEl.innerHTML = items
    .map((p) => {
      const st = STATUS_META[p.status] || STATUS_META.new;
      return `
        <button type="button" class="m-piece-item" data-open-piece="${p.client_uid}">
          <div class="m-piece-top">
            <strong>${p.title}</strong>
            <span class="${st.cls}">${st.label}</span>
          </div>
          <div class="m-piece-meta">
            <span>${p.key_signature}${p.last_measure ? ` · 停在 ${p.last_measure}` : ""}</span>
            <span class="tabular">${p.current_bpm || 0} / ${p.target_bpm} BPM</span>
          </div>
        </button>`;
    })
    .join("");

  listEl.onclick = (e) => {
    const btn = e.target.closest("[data-open-piece]");
    if (btn) openPieceDialog(btn.dataset.openPiece);
  };
}

function openPieceDialog(uid) {
  const piece = store.pieces.find((p) => p.client_uid === uid);
  if (!piece) return;
  const dialog = document.getElementById("m-piece-dialog");
  const body = document.getElementById("m-piece-dialog-body");

  body.innerHTML = `
    <div class="m-dialog-head">
      <h3>${piece.title}</h3>
      <button type="button" class="m-close" id="m-p-close">×</button>
    </div>
    <p class="m-sub">${piece.composer || ""} · ${piece.key_signature} · 累计 ${piece.total_minutes || 0} 分钟</p>

    <div class="m-mode-switch" id="m-p-status">
      ${Object.entries(STATUS_META)
        .map(([k, v]) => `<button type="button" class="m-seg ${piece.status === k ? "is-active" : ""}" data-st="${k}">${v.label}</button>`)
        .join("")}
    </div>

    <form id="m-p-log-form" class="m-card">
      <h3>记录一次练习</h3>
      <div class="m-field-row">
        <label class="m-field">
          <span>时长（分钟）</span>
          <input name="mins" type="number" min="1" class="m-input" value="15" required />
        </label>
        <label class="m-field">
          <span>稳态 BPM</span>
          <input name="bpm" type="number" min="20" max="240" class="m-input" value="${piece.current_bpm || ""}" />
        </label>
      </div>
      <label class="m-field">
        <span>停在小节 / 页码</span>
        <input name="stopped" class="m-input" value="${piece.last_measure || ""}" placeholder="例如 m.17 / P.2" />
      </label>
      <label class="m-field">
        <span>练习体会（可选）</span>
        <input name="memo" class="m-input" placeholder="记下本次手感或卡点" />
      </label>
      <button type="submit" class="m-btn-primary m-btn-full">记入本地手账</button>
    </form>

    <label class="m-field">
      <span>长期指法与易错批注</span>
      <textarea id="m-p-notes" rows="4" class="m-input">${piece.notes || ""}</textarea>
    </label>
    <button type="button" class="m-btn-subtle m-btn-full" id="m-p-save-notes">保存批注</button>
  `;

  body.querySelector("#m-p-close").addEventListener("click", () => dialog.close());
  body.querySelector("#m-p-status").addEventListener("click", (e) => {
    const b = e.target.closest("[data-st]");
    if (!b) return;
    piece.status = b.dataset.st;
    piece.updated_at = nowIso();
    markPieceDirty(piece.client_uid);
    saveStore();
    renderPieceList();
    body.querySelectorAll("#m-p-status .m-seg").forEach((x) => x.classList.toggle("is-active", x === b));
  });

  body.querySelector("#m-p-save-notes").addEventListener("click", () => {
    piece.notes = body.querySelector("#m-p-notes").value;
    piece.updated_at = nowIso();
    markPieceDirty(piece.client_uid);
    saveStore();
    toast("批注已暂存本地");
  });

  body.querySelector("#m-p-log-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const mins = Math.max(1, Number(fd.get("mins") || 15));
    const bpm = fd.get("bpm") ? Number(fd.get("bpm")) : null;
    const stopped = String(fd.get("stopped") || "").trim();
    const memo = String(fd.get("memo") || "").trim();
    const ts = nowIso();

    const log = {
      client_uid: makeUid(),
      piece_uid: piece.client_uid,
      log_type: "piece",
      duration_minutes: mins,
      bpm,
      stopped_at: stopped,
      memo,
      practiced_on: todayStr(),
      created_at: ts,
    };
    store.practiceLogs.unshift(log);
    store.pendingLogs.push(log);

    if (bpm) piece.current_bpm = bpm;
    if (stopped) piece.last_measure = stopped;
    if (piece.status === "new") piece.status = bpm ? "tempo_building" : "hands_separate";
    piece.total_minutes = (piece.total_minutes || 0) + mins;
    piece.last_practiced_at = ts;
    piece.updated_at = ts;
    markPieceDirty(piece.client_uid);

    saveStore();
    renderPieceList();
    dialog.close();
    toast("已记入本地手账，待同步到电脑");
  });

  dialog.showModal();
}

function markPieceDirty(uid) {
  if (!store.dirtyPieceUids.includes(uid)) {
    store.dirtyPieceUids.push(uid);
  }
}

// ---------------- 谱库查看模块 ----------------
function renderScoreList() {
  const el = document.getElementById("m-score-list");
  if (!store.scores || store.scores.length === 0) {
    el.innerHTML = `<p class="m-sub">尚无乐谱记录。先在电脑端导入 PDF，再点「同步」即可在此显示谱库与难点书签。</p>`;
    return;
  }
  const base = (store.serverUrl || window.location.origin).replace(/\/$/, "");
  el.innerHTML = store.scores
    .map((s) => {
      const bms = (s.bookmarks || []).map((b) => `P.${b.page} ${b.label}`).join(" / ");
      return `
        <article class="m-score-item">
          <strong>${s.title}</strong>
          <span class="m-muted">${s.composer || "古典乐谱"} · 上次看到第 ${s.last_page || 1} 页</span>
          ${bms ? `<div class="m-bm-text">难点页：${bms}</div>` : ""}
          <div class="m-score-links">
            <a class="m-btn-primary" href="${base}/api/scores/${s.id}/file" target="_blank" rel="noopener">打开 PDF</a>
            <a class="m-btn-subtle" href="${base}/api/scores/${s.id}/file?download=1">下载</a>
          </div>
        </article>`;
    })
    .join("");
}

// ---------------- 双通道无冲突同步引擎 ----------------
function pendingCount() {
  return store.dirtyPieceUids.length + store.pendingLogs.length + store.pendingAttempts.length;
}

function updateSyncIndicators() {
  const cnt = pendingCount();
  const topBtn = document.getElementById("m-top-sync-btn");
  const badge = document.getElementById("m-sync-badge");
  topBtn.classList.toggle("has-pending", cnt > 0);
  badge.textContent = cnt > 0 ? `待同步 ${cnt}` : "已就绪";

  document.getElementById("m-sync-pending").textContent = `${cnt} 项`;
  document.getElementById("m-sync-last").textContent = store.lastSyncAt ? store.lastSyncAt.replace("T", " ").slice(5, 16) : "尚未同步";
  document.getElementById("m-sync-attempts").textContent = `${store.quizAttempts.length} 题`;
  document.getElementById("m-sync-streak").textContent = `${computeLocalStreak()} 天`;
  const urlInput = document.getElementById("m-server-url");
  if (urlInput && !urlInput.value) urlInput.value = store.serverUrl || window.location.origin;
}

function applySnapshotLocally(snapshot, clearPending = true) {
  if (!snapshot) return;
  if (Array.isArray(snapshot.pieces) && snapshot.pieces.length > 0) {
    const incomingMap = new Map(snapshot.pieces.map((p) => [p.client_uid || `piece:${p.title}|${p.composer}`, p]));
    // 合并保留本地较新曲目
    for (const lp of store.pieces) {
      const uid = lp.client_uid;
      const ip = incomingMap.get(uid);
      if (!ip) {
        incomingMap.set(uid, lp);
      } else if ((lp.updated_at || "") > (ip.updated_at || "")) {
        incomingMap.set(uid, lp);
      }
    }
    store.pieces = [...incomingMap.values()];
  }

  if (Array.isArray(snapshot.practice_logs)) {
    const logMap = new Map(store.practiceLogs.map((l) => [l.client_uid, l]));
    for (const l of snapshot.practice_logs) {
      if (l.client_uid) logMap.set(l.client_uid, l);
    }
    store.practiceLogs = [...logMap.values()].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  }

  if (Array.isArray(snapshot.quiz_attempts)) {
    const attMap = new Map(store.quizAttempts.map((a) => [a.client_uid, a]));
    for (const a of snapshot.quiz_attempts) {
      if (a.client_uid) attMap.set(a.client_uid, a);
    }
    store.quizAttempts = [...attMap.values()];
  }

  if (Array.isArray(snapshot.scores)) {
    store.scores = snapshot.scores;
  }

  if (clearPending) {
    store.dirtyPieceUids = [];
    store.pendingLogs = [];
    store.pendingAttempts = [];
  }
  store.lastSyncAt = nowIso();
  saveStore();
  renderQuizMiniStats();
  if (activeTab === "memory") renderPieceList();
  if (activeTab === "scores") renderScoreList();
}

async function syncWithLanServer(silent = false) {
  const inputUrl = document.getElementById("m-server-url").value.trim() || store.serverUrl || DEFAULT_SERVER_BASE;
  const base = inputUrl.replace(/\/$/, "");
  store.serverUrl = base;

  const dirtyPieces = store.pieces.filter((p) => store.dirtyPieceUids.includes(p.client_uid));
  const payload = {
    pieces: dirtyPieces,
    practice_logs: store.pendingLogs,
    quiz_attempts: store.pendingAttempts,
  };

  try {
    const res = await fetch(`${base}/api/sync/merge`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      openPinDialog(base, silent);
      return;
    }
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "服务端返回错误");
    applySnapshotLocally(data.snapshot, true);
    if (!silent) {
      const s = data.summary || {};
      toast(`同步成功：合并 ${s.added_attempts || 0} 题识谱、${s.added_logs || 0} 条打卡`);
    }
  } catch (err) {
    if (!silent) {
      toast(`未连上电脑服务（${err.message}），数据安全留在手机本地`, "error");
    }
  }
}

function openPinDialog(serverBase, silent) {
  const dialog = document.getElementById("m-pin-dialog");
  if (!dialog || dialog.open) return;
  const form = document.getElementById("m-pin-form");
  const origin = new URL(serverBase, window.location.href).origin;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const pin = String(new FormData(form).get("pin") || "").trim();
    if (!pin) return;
    try {
      const res = await fetch(`${origin}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (data.ok) {
        form.reset();
        dialog.close();
        toast("口令已通过，正在同步数据...");
        syncWithLanServer(false);
      } else {
        toast(data.message || "口令错误，请重试", "error");
      }
    } catch (err) {
      toast(`验证失败：${err.message}`, "error");
    }
  };
  if (!silent) {
    dialog.showModal();
  } else {
    // 首次远程访问若未登录，也温和弹出一次口令框方便立刻同步
    dialog.showModal();
  }
}

async function exportSnapshotFile() {
  const snap = {
    schema_version: 1,
    exported_at: nowIso(),
    source: "android-pwa",
    pieces: store.pieces,
    practice_logs: store.practiceLogs,
    quiz_attempts: store.quizAttempts,
    scores: store.scores,
  };
  const jsonText = JSON.stringify(snap, null, 2);
  const blob = new Blob([jsonText], { type: "application/json" });
  const file = new File([blob], "fp30x-sync.json", { type: "application/json" });

  // Android Chrome 优先唤起系统分享，直接存进 Google Drive App
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: "FP-30X 同步快照",
        text: "请保存到 Google Drive 的 FP30X 同步文件夹覆盖 fp30x-sync.json",
        files: [file],
      });
      toast("已唤起系统分享");
      return;
    } catch {
      // 用户取消或分享不可用时回退普通下载
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "fp30x-sync.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("已导出 fp30x-sync.json，可上传至 Google Drive");
}

async function importSnapshotFile(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.pieces)) {
      throw new Error("不是有效的 fp30x-sync.json 文件");
    }
    applySnapshotLocally(data, false);
    toast("已合并快照数据到手机端");
  } catch (err) {
    toast(`导入失败：${err.message}`, "error");
  }
}

// ---------------- Android Web MIDI 监听（OTG / 蓝牙直连 FP-30X） ----------------
async function initMobileMidi() {
  if (!navigator.requestMIDIAccess) return;
  try {
    const access = await navigator.requestMIDIAccess({ sysex: false });
    const bindInputs = () => {
      for (const inp of access.inputs.values()) {
        if (inp.state === "connected") {
          inp.onmidimessage = (ev) => {
            const [st, d1, d2 = 0] = ev.data;
            if ((st & 0xf0) === 0x90 && d2 > 0 && activeTab === "quiz") {
              evaluateAnswer({ midi: d1, source: "android_midi" });
            }
          };
        }
      }
    };
    bindInputs();
    access.onstatechange = bindInputs;
  } catch {
    // ignore
  }
}

// ---------------- 事件绑定与启动 ----------------
function initEvents() {
  document.querySelectorAll(".m-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  document.getElementById("m-top-sync-btn").addEventListener("click", () => switchTab("sync"));
  try {
    const rf = sessionStorage.getItem("jellyfish_mobile_refreshed");
    if (rf) {
      sessionStorage.removeItem("jellyfish_mobile_refreshed");
      toast("✅ 刷新完成，已加载最新版（v19）");
    }
    const cu = new URL(window.location.href);
    if (cu.searchParams.has("_r")) {
      cu.searchParams.delete("_r");
      window.history.replaceState({}, "", cu.toString());
    }
  } catch {
    // ignore
  }
  document.getElementById("m-hard-refresh-btn")?.addEventListener("click", async () => {
    toast("正在检查并拉取最新版本...");
    let reachable = false;
    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 1800);
      const r = await fetch(`${BASE_PATH}/api/health?_t=${Date.now()}`, {
        cache: "no-store",
        credentials: "include",
        signal: ctrl.signal,
      });
      window.clearTimeout(t);
      reachable = r.ok;
    } catch {
      reachable = false;
    }
    if (!reachable) {
      toast("当前离线，已保留本地缓存版本");
      return;
    }
    try {
      sessionStorage.setItem("jellyfish_mobile_refreshed", String(Date.now()));
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => !k.includes("steinway-samples")).map((k) => caches.delete(k))
        );
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {
      // ignore
    }
    const u = new URL(window.location.href);
    u.searchParams.set("_r", String(Date.now()));
    window.location.replace(u.toString());
  });

  // 识谱难度切换
  document.getElementById("m-level-bar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-level]");
    if (!btn) return;
    quizLevel = Number(btn.dataset.level);
    document.querySelectorAll("#m-level-bar .m-seg").forEach((x) => x.classList.toggle("is-active", x === btn));
    nextQuestion();
  });

  // 输入模式切换（单手音名 vs 触控琴键）
  document.getElementById("m-input-mode-switch").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn) return;
    inputMode = btn.dataset.mode;
    document.querySelectorAll("#m-input-mode-switch .m-seg").forEach((x) => x.classList.toggle("is-active", x === btn));
    document.getElementById("m-pad-names").hidden = inputMode !== "names";
    document.getElementById("m-pad-piano").hidden = inputMode !== "piano";
  });

  document.getElementById("m-acc-row").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-acc]");
    if (!btn) return;
    selectedAcc = btn.dataset.acc;
    document.querySelectorAll(".m-acc-btn").forEach((x) => x.classList.toggle("is-active", x === btn));
  });

  document.getElementById("m-letter-grid").addEventListener("pointerdown", (e) => {
    const btn = e.target.closest("[data-letter]");
    if (!btn) return;
    e.preventDefault();
    evaluateAnswer({ letter: btn.dataset.letter, acc: selectedAcc, source: "mobile_names", buttonEl: btn });
  });

  document.getElementById("m-oct-down").addEventListener("click", () => setPianoOctave(pianoBaseOctave - 1));
  document.getElementById("m-oct-up").addEventListener("click", () => setPianoOctave(pianoBaseOctave + 1));
  document.getElementById("m-sprint-btn").addEventListener("click", toggleSprint);

  document.getElementById("m-btn-replay").addEventListener("click", () => {
    if (!currentPrompt) return;
    const m = currentPrompt.events[stepIdx]?.notes[0]?.midi;
    if (m) {
      audio.noteOn(m, 0.76);
      setTimeout(() => audio.noteOff(m), 450);
    }
  });

  document.getElementById("m-btn-skip").addEventListener("click", () => {
    if (!currentPrompt) return;
    const n = currentPrompt.events[stepIdx]?.notes[0];
    setFeedback(`答案：${n ? midiToNoteName(n.midi) : currentPrompt.noteLabel}`, "info");
    setTimeout(nextQuestion, 850);
  });

  // 手账筛选与新增
  document.getElementById("m-mem-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    memFilter = b.dataset.cat;
    document.querySelectorAll("#m-mem-filter .m-seg").forEach((x) => x.classList.toggle("is-active", x === b));
    renderPieceList();
  });
  document.getElementById("m-mem-search").addEventListener("input", (e) => {
    memSearch = e.target.value.trim();
    renderPieceList();
  });

  const addDialog = document.getElementById("m-add-dialog");
  document.getElementById("m-add-piece-btn").addEventListener("click", () => addDialog.showModal());
  addDialog.querySelector("[data-close]").addEventListener("click", () => addDialog.close());
  document.getElementById("m-add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const title = String(fd.get("title") || "").trim();
    const composer = String(fd.get("composer") || "").trim();
    if (!title) return;
    const ts = nowIso();
    const uid = `piece:${title}|${composer}`;
    store.pieces.unshift({
      client_uid: uid,
      title,
      composer,
      category: String(fd.get("category") || "classical_mini"),
      key_signature: "C 大调",
      status: "new",
      current_bpm: 0,
      target_bpm: Number(fd.get("target_bpm") || 100),
      last_measure: "",
      notes: String(fd.get("notes") || "").trim(),
      total_minutes: 0,
      created_at: ts,
      updated_at: ts,
    });
    markPieceDirty(uid);
    saveStore();
    e.target.reset();
    addDialog.close();
    renderPieceList();
    toast("已新增曲目到本地手账");
  });

  const pinDialog = document.getElementById("m-pin-dialog");
  pinDialog?.querySelector("[data-close]")?.addEventListener("click", () => pinDialog.close());

  // 同步按钮
  document.getElementById("m-lan-sync-btn").addEventListener("click", () => syncWithLanServer(false));
  document.getElementById("m-export-snap-btn").addEventListener("click", exportSnapshotFile);
  const importInput = document.getElementById("m-import-file");
  document.getElementById("m-import-snap-btn").addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", () => {
    const f = importInput.files?.[0];
    if (f) importSnapshotFile(f);
    importInput.value = "";
  });

  // PWA 安装捕获
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById("m-install-pwa-btn");
    btn.hidden = false;
    btn.onclick = async () => {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      btn.hidden = true;
    };
  });
}

// ---------------- 施坦威 88 键实录音源自动加载（支持在线拉取与 SW 离线缓存） ----------------
function buildDefaultSteinwayList() {
  const flats = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const list = [];
  for (let midi = 21; midi <= 108; midi++) {
    const oct = Math.floor(midi / 12) - 1;
    const name = `${flats[midi % 12]}${oct}`;
    list.push({ name, url: `assets/samples/${name}.mp3` });
  }
  return list;
}

async function initSteinwayAudio() {
  const unlockOnce = () => {
    audio.unlock();
    window.removeEventListener("pointerdown", unlockOnce, true);
    window.removeEventListener("touchstart", unlockOnce, true);
  };
  window.addEventListener("pointerdown", unlockOnce, true);
  window.addEventListener("touchstart", unlockOnce, true);

  let sampleList = null;
  try {
    const res = await fetch(`${BASE_PATH}/api/samples`, { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && Array.isArray(data.samples) && data.samples.length > 0) {
        sampleList = data.samples.map((s) => ({
          ...s,
          url: s.url.startsWith("/") ? `${BASE_PATH}${s.url}` : s.url,
        }));
      }
    }
  } catch {
    // 离线时直接使用标准 88 键列表，由 Service Worker 缓存命中
  }

  if (!sampleList) {
    sampleList = buildDefaultSteinwayList();
  }

  audio.setProfile("steinway_grand");
  const n = await audio.loadLocalSamples(sampleList);
  if (n > 0) {
    toast(`🎹 施坦威三角琴就绪（${n} 键实录）`);
  }
}

// 注册 Service Worker（兼容根路径与 /piano/ 前缀）
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${BASE_PATH}/sw.js`).catch(() => {});
}

initEvents();
renderMobilePiano();
renderQuizMiniStats();
updateSyncIndicators();
nextQuestion();
initMobileMidi();
initSteinwayAudio();
// 如果打开时正连着家里的局域网电脑，静默拉取并合并一次最新数据
syncWithLanServer(true);
