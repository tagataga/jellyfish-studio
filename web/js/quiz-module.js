/**
 * 「按下式」识谱 Quiz 特训模块
 * - Lv.1 高音基础 / Lv.2 低音专项 / Lv.3 上下加线 / Lv.4 1~3 升降调号 / Lv.5 双手音程、和弦与短乐句
 * - 弱点记忆与自适应加权抽题 + 音位反应耗时热力图 + 每日 3 分钟打卡 + 离线自动演示答题
 */

import { KEY_SIGNATURES, renderStaffSvg } from "./staff-svg.js";
import { midiToNoteName } from "./audio-engine.js";

const LETTER_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteToMidi(letter, octave, accidental = "") {
  let semi = LETTER_SEMITONE[letter];
  if (accidental === "#") semi += 1;
  if (accidental === "b") semi -= 1;
  return (octave + 1) * 12 + semi;
}

function getKeyAccidentalForLetter(keySig, letter) {
  const info = KEY_SIGNATURES[keySig];
  if (!info || !info.type) return "";
  return info.accidentals.includes(letter) ? info.type : "";
}

function buildScalePool(lettersWithOctaves, clef, keySig = "C") {
  return lettersWithOctaves.map(([letter, octave]) => {
    const keyAcc = getKeyAccidentalForLetter(keySig, letter);
    const midi = noteToMidi(letter, octave, keyAcc);
    const label = `${letter}${keyAcc}${octave}`;
    return {
      promptId: `${clef}:${keySig}:${label}`,
      clef,
      keySig,
      noteLabel: label,
      midiNotes: [midi],
      events: [
        {
          notes: [{ letter, octave, accidental: "", clef, midi }],
          state: "active",
        },
      ],
    };
  });
}

// 各级题库定义
const TREBLE_BASIC = [
  ["C", 4], ["D", 4], ["E", 4], ["F", 4], ["G", 4], ["A", 4], ["B", 4],
  ["C", 5], ["D", 5], ["E", 5], ["F", 5], ["G", 5],
];

const BASS_BASIC = [
  ["F", 2], ["G", 2], ["A", 2], ["B", 2],
  ["C", 3], ["D", 3], ["E", 3], ["F", 3], ["G", 3], ["A", 3], ["B", 3], ["C", 4],
];

const TREBLE_LEDGER = [
  ["G", 3], ["A", 3], ["B", 3], ["C", 4],
  ["G", 5], ["A", 5], ["B", 5], ["C", 6], ["D", 6], ["E", 6],
];

const BASS_LEDGER = [
  ["C", 2], ["D", 2], ["E", 2], ["F", 2],
  ["B", 3], ["C", 4], ["D", 4], ["E", 4], ["F", 4],
];

const LEVEL4_KEYS = ["G", "D", "A", "F", "Bb", "Eb"];

function buildLevel5Prompts() {
  // 双手音程、柱式和弦与 3 音短乐句（C / G / F 调）
  const items = [
    // 双手同时按（低音根音 + 高音旋律音）
    {
      promptId: "grand:C:C3+E4",
      clef: "grand",
      keySig: "C",
      noteLabel: "左手 C3 + 右手 E4",
      midiNotes: [48, 64],
      events: [
        {
          notes: [
            { letter: "C", octave: 3, accidental: "", clef: "bass", midi: 48 },
            { letter: "E", octave: 4, accidental: "", clef: "treble", midi: 64 },
          ],
          state: "active",
        },
      ],
    },
    {
      promptId: "grand:C:G2+D4",
      clef: "grand",
      keySig: "C",
      noteLabel: "左手 G2 + 右手 D4",
      midiNotes: [43, 62],
      events: [
        {
          notes: [
            { letter: "G", octave: 2, accidental: "", clef: "bass", midi: 43 },
            { letter: "D", octave: 4, accidental: "", clef: "treble", midi: 62 },
          ],
          state: "active",
        },
      ],
    },
    {
      promptId: "grand:C:F2+A4",
      clef: "grand",
      keySig: "C",
      noteLabel: "左手 F2 + 右手 A4",
      midiNotes: [41, 69],
      events: [
        {
          notes: [
            { letter: "F", octave: 2, accidental: "", clef: "bass", midi: 41 },
            { letter: "A", octave: 4, accidental: "", clef: "treble", midi: 69 },
          ],
          state: "active",
        },
      ],
    },
    {
      promptId: "grand:G:G2+B4",
      clef: "grand",
      keySig: "G",
      noteLabel: "G 大调：G2 + B4",
      midiNotes: [43, 71],
      events: [
        {
          notes: [
            { letter: "G", octave: 2, accidental: "", clef: "bass", midi: 43 },
            { letter: "B", octave: 4, accidental: "", clef: "treble", midi: 71 },
          ],
          state: "active",
        },
      ],
    },
    {
      promptId: "grand:F:F2+Bb4",
      clef: "grand",
      keySig: "F",
      noteLabel: "F 大调：F2 + Bb4",
      midiNotes: [41, 70],
      events: [
        {
          notes: [
            { letter: "F", octave: 2, accidental: "", clef: "bass", midi: 41 },
            { letter: "B", octave: 4, accidental: "", clef: "treble", midi: 70 },
          ],
          state: "active",
        },
      ],
    },
    // 右手常见三度/五度/三和弦
    {
      promptId: "treble:C:C4+E4+G4",
      clef: "treble",
      keySig: "C",
      noteLabel: "C 大三和弦（C4-E4-G4）",
      midiNotes: [60, 64, 67],
      events: [
        {
          notes: [
            { letter: "C", octave: 4, accidental: "", clef: "treble", midi: 60 },
            { letter: "E", octave: 4, accidental: "", clef: "treble", midi: 64 },
            { letter: "G", octave: 4, accidental: "", clef: "treble", midi: 67 },
          ],
          state: "active",
        },
      ],
    },
    {
      promptId: "bass:C:C3+G3",
      clef: "bass",
      keySig: "C",
      noteLabel: "左手纯五度（C3-G3）",
      midiNotes: [48, 55],
      events: [
        {
          notes: [
            { letter: "C", octave: 3, accidental: "", clef: "bass", midi: 48 },
            { letter: "G", octave: 3, accidental: "", clef: "bass", midi: 55 },
          ],
          state: "active",
        },
      ],
    },
    // 极短 3~4 音乐句（贴近 849 视奏）
    {
      promptId: "phrase:treble:C4-E4-G4-C5",
      clef: "treble",
      keySig: "C",
      noteLabel: "C 分解琶音短句（C4-E4-G4-C5）",
      midiNotes: [60, 64, 67, 72],
      isSequence: true,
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
      noteLabel: "左手阿尔贝蒂低音（C3-G3-E3-G3）",
      midiNotes: [48, 55, 52, 55],
      isSequence: true,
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
      noteLabel: "G 大调短句（G4-A4-B4-F#4）",
      midiNotes: [67, 69, 71, 66],
      isSequence: true,
      events: [
        { notes: [{ letter: "G", octave: 4, accidental: "", clef: "treble", midi: 67 }], state: "active" },
        { notes: [{ letter: "A", octave: 4, accidental: "", clef: "treble", midi: 69 }], state: "pending" },
        { notes: [{ letter: "B", octave: 4, accidental: "", clef: "treble", midi: 71 }], state: "pending" },
        { notes: [{ letter: "F", octave: 4, accidental: "", clef: "treble", midi: 66 }], state: "pending" },
      ],
    },
  ];
  return items;
}

export const QUIZ_LEVELS = [
  { id: 1, name: "Lv.1 高音基础", desc: "高音谱表 C4–G5 自然音，建立零延迟位置感" },
  { id: 2, name: "Lv.2 低音专项", desc: "专攻低音谱表 F2–C4，突破左手识谱卡顿" },
  { id: 3, name: "Lv.3 上下加线", desc: "高/低音谱表上下 1~3 条加线强化" },
  { id: 4, name: "Lv.4 调号反应", desc: "1~3 升降号（G/D/A/F/Bb/Eb），贴合车尔尼 849" },
  { id: 5, name: "Lv.5 和弦与短句", desc: "双行大谱表音程、柱式和弦与 4 音短乐句秒认" },
];

export class QuizModule {
  constructor({ rootEl, midiBridge, keyboardView, audioEngine, api, onStatsUpdated }) {
    this.root = rootEl;
    this.midi = midiBridge;
    this.keyboard = keyboardView;
    this.audio = audioEngine;
    this.api = api;
    this.onStatsUpdated = onStatsUpdated;

    this.level = 2; // 默认优先进入用户最想攻克的低音专项，随时一键切换
    this.clefFilter = "auto"; // auto | treble | bass
    this.adaptiveWeakness = true;
    this.showGuideHints = false;
    this.activeView = false;

    this.stats = { total_attempts: 0, overall_accuracy: 0, overall_avg_ms: 0, by_clef: {}, by_prompt: [], weakest: [] };
    this.weightMap = new Map();

    // 当前题目状态
    this.currentPrompt = null;
    this.promptStartedAt = 0;
    this.sequenceStepIdx = 0;
    this.heldChordNotes = new Set();
    this.lockInput = false;

    // 本轮连击统计
    this.streak = 0;
    this.bestStreak = 0;
    this.sessionTotal = 0;
    this.sessionCorrect = 0;

    // 3 分钟打卡计时器
    this.sprintActive = false;
    this.sprintRemainingSec = 180;
    this.sprintTimerId = null;

    // 离线自动模拟演奏答题目
    this.autoSimActive = false;
    this.autoSimTimer = null;

    this._renderShell();
    this._bindEvents();
  }

  setActiveView(isActive) {
    this.activeView = isActive;
    if (isActive && !this.currentPrompt) {
      this.nextQuestion();
    }
    if (!isActive && this.autoSimActive) {
      this.toggleAutoSim(false);
    }
  }

  updateStats(stats) {
    if (!stats) return;
    this.stats = stats;
    this.weightMap.clear();
    for (const item of stats.by_prompt || []) {
      this.weightMap.set(item.prompt_id, item.weakness_weight || 1.0);
    }
    this._renderHeatmapAndMetrics();
  }

  _renderShell() {
    this.root.innerHTML = `
      <div class="quiz-layout">
        <section class="quiz-main">
          <div class="section-head">
            <div>
              <h2>识谱反应特训</h2>
              <p class="section-sub">按下电钢琴琴键、电脑键盘或底部虚拟琴键立即判定，系统自动记住卡顿音位并提高出题权重。</p>
            </div>
            <div class="quiz-actions">
              <button type="button" class="btn btn-primary" id="quiz-sprint-btn">开始 3 分钟冲连击</button>
              <button type="button" class="btn btn-subtle" id="quiz-autosim-btn">模拟真琴自动作答</button>
            </div>
          </div>

          <div class="segmented-bar" id="quiz-level-tabs" role="tablist" aria-label="识谱难度等级">
            ${QUIZ_LEVELS.map(
              (lv) => `
              <button type="button" role="tab" class="seg-item ${lv.id === this.level ? "is-active" : ""}" data-level="${lv.id}" title="${lv.desc}">
                ${lv.name}
              </button>`
            ).join("")}
          </div>

          <div class="quiz-options-row">
            <label class="toggle-inline">
              <input type="checkbox" id="quiz-adaptive-toggle" checked />
              <span>定向加权薄弱音位</span>
            </label>
            <label class="toggle-inline">
              <input type="checkbox" id="quiz-guide-toggle" />
              <span>显示参考线（G4 / F3）</span>
            </label>
            <div class="quiz-level-desc" id="quiz-level-desc"></div>
          </div>

          <div class="staff-stage" id="quiz-staff-stage">
            <div class="staff-stage__meta">
              <span id="quiz-key-indicator" class="tabular">C 大调</span>
              <span id="quiz-sprint-clock" class="tabular sprint-clock" hidden>03:00</span>
              <span id="quiz-feedback-banner" class="quiz-feedback">等待按键作答</span>
            </div>
            <div class="staff-canvas" id="quiz-staff-canvas"></div>
            <div class="staff-stage__footer">
              <button type="button" class="link-btn" id="quiz-replay-btn">试听参考音</button>
              <button type="button" class="link-btn" id="quiz-skip-btn">跳过并看答案</button>
            </div>
          </div>

          <div class="quiz-metrics-strip">
            <div class="metric-cell">
              <span class="metric-label">当前连击</span>
              <strong class="metric-value tabular" id="quiz-streak">0</strong>
            </div>
            <div class="metric-cell">
              <span class="metric-label">最近反应</span>
              <strong class="metric-value tabular" id="quiz-last-ms">—</strong>
            </div>
            <div class="metric-cell">
              <span class="metric-label">总平均耗时</span>
              <strong class="metric-value tabular" id="quiz-avg-ms">—</strong>
            </div>
            <div class="metric-cell">
              <span class="metric-label">累计正确率</span>
              <strong class="metric-value tabular" id="quiz-accuracy">—</strong>
            </div>
          </div>
        </section>

        <aside class="quiz-sidebar">
          <div class="panel-block">
            <div class="panel-head">
              <h3>高低音谱表对比</h3>
            </div>
            <div class="clef-compare" id="quiz-clef-compare"></div>
          </div>

          <div class="panel-block">
            <div class="panel-head">
              <h3>音位弱点热力图</h3>
              <button type="button" class="link-btn" id="quiz-reset-stats">清空统计</button>
            </div>
            <p class="panel-note">颜色越暖代表反应越慢或易错，系统会自动多出这些音。</p>
            <div class="heatmap-grid" id="quiz-heatmap-grid"></div>
          </div>

          <div class="panel-block">
            <div class="panel-head">
              <h3>最容易卡顿的音位</h3>
            </div>
            <div class="weakest-list" id="quiz-weakest-list"></div>
          </div>
        </aside>
      </div>
    `;
  }

  _bindEvents() {
    const levelTabs = this.root.querySelector("#quiz-level-tabs");
    levelTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-level]");
      if (!btn) return;
      this.level = Number(btn.dataset.level);
      levelTabs.querySelectorAll(".seg-item").forEach((el) => el.classList.toggle("is-active", el === btn));
      this._updateLevelDesc();
      this.nextQuestion();
    });

    this.root.querySelector("#quiz-adaptive-toggle").addEventListener("change", (e) => {
      this.adaptiveWeakness = e.target.checked;
    });
    this.root.querySelector("#quiz-guide-toggle").addEventListener("change", (e) => {
      this.showGuideHints = e.target.checked;
      this._redrawCurrentStaff();
    });

    this.root.querySelector("#quiz-replay-btn").addEventListener("click", () => {
      if (!this.currentPrompt) return;
      const ev = this.currentPrompt.events[this.sequenceStepIdx] || this.currentPrompt.events[0];
      (ev.notes || []).forEach((n, idx) => {
        setTimeout(() => {
          this.audio.noteOn(n.midi, 0.72);
          setTimeout(() => this.audio.noteOff(n.midi), 480);
        }, idx * 80);
      });
    });

    this.root.querySelector("#quiz-skip-btn").addEventListener("click", () => {
      if (!this.currentPrompt) return;
      const ev = this.currentPrompt.events[this.sequenceStepIdx] || this.currentPrompt.events[0];
      const names = (ev.notes || []).map((n) => midiToNoteName(n.midi)).join(" + ");
      (ev.notes || []).forEach((n) => this.keyboard.flashFeedback(n.midi, "target"));
      this._setFeedback(`正确答案：${names}`, "info");
      window.setTimeout(() => this.nextQuestion(), 900);
    });

    this.root.querySelector("#quiz-sprint-btn").addEventListener("click", () => {
      if (this.sprintActive) {
        this._finishSprint(false);
      } else {
        this._startSprint();
      }
    });

    this.root.querySelector("#quiz-autosim-btn").addEventListener("click", () => {
      this.toggleAutoSim(!this.autoSimActive);
    });

    this.root.querySelector("#quiz-reset-stats").addEventListener("click", async () => {
      if (!window.confirm("确定清空所有识谱反应历史数据吗？")) return;
      const res = await this.api.post("/api/quiz/reset", {});
      if (res.ok) {
        this.updateStats(res.quiz_stats);
        this.onStatsUpdated?.(res.quiz_stats);
      }
    });

    // 监听全局 MIDI / 键盘 / 鼠标按下的音符
    this.midi.on("noteon", (ev) => {
      if (!this.activeView || !this.currentPrompt || this.lockInput) return;
      if (ev.source === "demo") return; // 示范曲不参与 Quiz 判定
      this._handleIncomingNoteOn(ev);
    });

    this.midi.on("noteoff", (ev) => {
      this.heldChordNotes.delete(ev.midi);
    });

    this._updateLevelDesc();
    this._renderHeatmapAndMetrics();
  }

  _updateLevelDesc() {
    const info = QUIZ_LEVELS.find((l) => l.id === this.level);
    const el = this.root.querySelector("#quiz-level-desc");
    if (el && info) el.textContent = info.desc;
  }

  _getPoolForCurrentLevel() {
    if (this.level === 1) {
      return buildScalePool(TREBLE_BASIC, "treble", "C");
    }
    if (this.level === 2) {
      return buildScalePool(BASS_BASIC, "bass", "C");
    }
    if (this.level === 3) {
      return [
        ...buildScalePool(TREBLE_LEDGER, "treble", "C"),
        ...buildScalePool(BASS_LEDGER, "bass", "C"),
      ];
    }
    if (this.level === 4) {
      const pool = [];
      for (const ks of LEVEL4_KEYS) {
        // 调号训练精选高/低音谱表最易受调号影响的代表音域
        pool.push(...buildScalePool(TREBLE_BASIC.slice(0, 9), "treble", ks));
        pool.push(...buildScalePool(BASS_BASIC.slice(2, 11), "bass", ks));
      }
      return pool;
    }
    return buildLevel5Prompts();
  }

  nextQuestion() {
    const pool = this._getPoolForCurrentLevel();
    if (pool.length === 0) return;

    // 避免与上一题完全重复
    const prevId = this.currentPrompt?.promptId;
    const candidates = pool.length > 1 ? pool.filter((p) => p.promptId !== prevId) : pool;

    // 定向加权采样：弱点音位权重更高；尚未练过的音位给 1.6 基础探索权重
    let chosen = candidates[0];
    if (this.adaptiveWeakness) {
      const weights = candidates.map((p) => this.weightMap.get(p.promptId) ?? 1.6);
      const total = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * total;
      for (let i = 0; i < candidates.length; i++) {
        r -= weights[i];
        if (r <= 0) {
          chosen = candidates[i];
          break;
        }
      }
    } else {
      chosen = candidates[Math.floor(Math.random() * candidates.length)];
    }

    // 深拷贝事件状态
    this.currentPrompt = {
      ...chosen,
      events: chosen.events.map((ev, idx) => ({
        notes: ev.notes.map((n) => ({ ...n })),
        state: idx === 0 ? "active" : "pending",
      })),
    };
    this.sequenceStepIdx = 0;
    this.heldChordNotes.clear();
    this.lockInput = false;
    this.promptStartedAt = performance.now();

    const keyLabel = KEY_SIGNATURES[this.currentPrompt.keySig]?.label || "C 大调";
    const clefText =
      this.currentPrompt.clef === "bass"
        ? "低音谱表"
        : this.currentPrompt.clef === "grand"
          ? "双行大谱表"
          : "高音谱表";
    this.root.querySelector("#quiz-key-indicator").textContent = `${clefText} · ${keyLabel}`;
    this._setFeedback("按下对应琴键", "idle");
    this._redrawCurrentStaff();

    if (this.autoSimActive) {
      this._scheduleAutoSimAnswer();
    }
  }

  _redrawCurrentStaff() {
    if (!this.currentPrompt) return;
    const canvas = this.root.querySelector("#quiz-staff-canvas");
    renderStaffSvg(canvas, {
      clef: this.currentPrompt.clef,
      keySig: this.currentPrompt.keySig,
      events: this.currentPrompt.events,
      showGuideHints: this.showGuideHints,
    });
  }

  async _handleIncomingNoteOn({ midi, source }) {
    const currentEvent = this.currentPrompt.events[this.sequenceStepIdx];
    const targetMidis = currentEvent.notes.map((n) => n.midi);
    const isChord = targetMidis.length > 1;

    if (isChord) {
      if (!targetMidis.includes(midi)) {
        this._recordMistake(midi, source);
        return;
      }
      this.heldChordNotes.add(midi);
      this.keyboard.flashFeedback(midi, "correct");
      const allMatched = targetMidis.every((m) => this.heldChordNotes.has(m));
      if (!allMatched) {
        this._setFeedback(`已按下 ${this.heldChordNotes.size}/${targetMidis.length} 个音，请补齐和弦`, "info");
        return;
      }
    } else {
      if (midi !== targetMidis[0]) {
        this._recordMistake(midi, source);
        return;
      }
      this.keyboard.flashFeedback(midi, "correct");
    }

    // 当前步骤正确
    currentEvent.state = "correct";
    this._redrawCurrentStaff();

    if (this.sequenceStepIdx < this.currentPrompt.events.length - 1) {
      this.sequenceStepIdx += 1;
      this.currentPrompt.events[this.sequenceStepIdx].state = "active";
      this._redrawCurrentStaff();
      this._setFeedback(`连贯推进 ${this.sequenceStepIdx}/${this.currentPrompt.events.length}`, "correct");
      return;
    }

    // 整题完成
    const reactionMs = Math.max(80, Math.round(performance.now() - this.promptStartedAt));
    this.lockInput = true;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.sessionTotal += 1;
    this.sessionCorrect += 1;

    this.audio.playFeedback("correct");
    this.root.querySelector("#quiz-streak").textContent = String(this.streak);
    this.root.querySelector("#quiz-last-ms").textContent = `${reactionMs} ms`;
    this._setFeedback(`命中 ${this.currentPrompt.noteLabel} · ${reactionMs} ms`, "correct");

    this._submitAttempt(true, reactionMs, source);

    window.setTimeout(() => {
      if (this.activeView) this.nextQuestion();
    }, 340);
  }

  _recordMistake(pressedMidi, source) {
    const reactionMs = Math.max(80, Math.round(performance.now() - this.promptStartedAt));
    this.streak = 0;
    this.sessionTotal += 1;
    this.root.querySelector("#quiz-streak").textContent = "0";
    this.keyboard.flashFeedback(pressedMidi, "wrong");
    this.audio.playFeedback("wrong");

    const curEv = this.currentPrompt.events[this.sequenceStepIdx];
    curEv.state = "wrong";
    this._redrawCurrentStaff();
    this._setFeedback(`按下了 ${midiToNoteName(pressedMidi)}，再看一眼谱位或调号`, "wrong");

    this._submitAttempt(false, reactionMs, source);

    window.setTimeout(() => {
      if (curEv.state === "wrong") {
        curEv.state = "active";
        this._redrawCurrentStaff();
      }
    }, 320);
  }

  async _submitAttempt(correct, reactionMs, source) {
    try {
      const res = await this.api.post("/api/quiz/attempt", {
        level: this.level,
        clef: this.currentPrompt.clef,
        key_sig: this.currentPrompt.keySig,
        prompt_id: this.currentPrompt.promptId,
        note_label: this.currentPrompt.noteLabel,
        midi_notes: this.currentPrompt.midiNotes,
        correct,
        reaction_ms: reactionMs,
        input_source: source || "virtual",
      });
      if (res.ok && res.quiz_stats) {
        this.updateStats(res.quiz_stats);
        this.onStatsUpdated?.(res.quiz_stats);
      }
    } catch {
      // 静默忽略网络抖动，不打断弹奏节奏
    }
  }

  _setFeedback(text, kind) {
    const el = this.root.querySelector("#quiz-feedback-banner");
    el.textContent = text;
    el.dataset.state = kind;
  }

  _startSprint() {
    this.sprintActive = true;
    this.sprintRemainingSec = 180;
    this.sessionTotal = 0;
    this.sessionCorrect = 0;
    this.streak = 0;
    this.root.querySelector("#quiz-streak").textContent = "0";

    const btn = this.root.querySelector("#quiz-sprint-btn");
    const clock = this.root.querySelector("#quiz-sprint-clock");
    btn.textContent = "结束本次打卡";
    clock.hidden = false;
    this._updateSprintClock();

    clearInterval(this.sprintTimerId);
    this.sprintTimerId = window.setInterval(() => {
      this.sprintRemainingSec -= 1;
      this._updateSprintClock();
      if (this.sprintRemainingSec <= 0) {
        this._finishSprint(true);
      }
    }, 1000);
    this.nextQuestion();
  }

  _updateSprintClock() {
    const mm = String(Math.floor(this.sprintRemainingSec / 60)).padStart(2, "0");
    const ss = String(this.sprintRemainingSec % 60).padStart(2, "0");
    this.root.querySelector("#quiz-sprint-clock").textContent = `${mm}:${ss}`;
  }

  async _finishSprint(completedFull) {
    clearInterval(this.sprintTimerId);
    this.sprintTimerId = null;
    this.sprintActive = false;

    const btn = this.root.querySelector("#quiz-sprint-btn");
    const clock = this.root.querySelector("#quiz-sprint-clock");
    btn.textContent = "开始 3 分钟冲连击";
    clock.hidden = true;

    const elapsedMin = Math.max(1, Math.round((180 - this.sprintRemainingSec) / 60));
    const acc = this.sessionTotal ? Math.round((this.sessionCorrect / this.sessionTotal) * 100) : 0;
    const memo = `Lv.${this.level} 识谱特训：完成 ${this.sessionCorrect}/${this.sessionTotal} 题（正确率 ${acc}%，最高连击 ${this.bestStreak}）`;

    if (this.sessionTotal > 0 || completedFull) {
      const res = await this.api.post("/api/quiz/session", {
        duration_minutes: completedFull ? 3 : elapsedMin,
        memo,
      });
      if (res.ok) {
        this._setFeedback(`打卡已记录：${memo}`, "correct");
        this.onStatsUpdated?.(this.stats, res.calendar);
      }
    }
  }

  toggleAutoSim(enable) {
    this.autoSimActive = Boolean(enable);
    clearTimeout(this.autoSimTimer);
    const btn = this.root.querySelector("#quiz-autosim-btn");
    btn.textContent = this.autoSimActive ? "停止模拟作答" : "模拟真琴自动作答";
    btn.classList.toggle("is-active", this.autoSimActive);
    if (this.autoSimActive) {
      this._scheduleAutoSimAnswer();
    }
  }

  _scheduleAutoSimAnswer() {
    clearTimeout(this.autoSimTimer);
    if (!this.autoSimActive || !this.currentPrompt) return;
    const delay = 620 + Math.random() * 680;
    this.autoSimTimer = window.setTimeout(() => {
      if (!this.autoSimActive || !this.currentPrompt) return;
      const curEv = this.currentPrompt.events[this.sequenceStepIdx];
      if (!curEv) return;
      // 90% 概率弹对，10% 模拟人类偶尔看错邻近音位以演示弱点热力图
      const makeMistake = Math.random() < 0.1;
      const notes = curEv.notes || [];
      if (makeMistake && notes.length === 1) {
        const wrongMidi = Math.max(21, Math.min(108, notes[0].midi + (Math.random() < 0.5 ? 2 : -2)));
        this.midi.triggerNoteOn(wrongMidi, 0.65, "virtual");
        setTimeout(() => this.midi.triggerNoteOff(wrongMidi, "virtual"), 220);
        this._scheduleAutoSimAnswer();
      } else {
        notes.forEach((n, idx) => {
          setTimeout(() => {
            this.midi.triggerNoteOn(n.midi, 0.72 + Math.random() * 0.15, "virtual");
            setTimeout(() => this.midi.triggerNoteOff(n.midi, "virtual"), 340);
          }, idx * 45);
        });
        if (this.sequenceStepIdx < this.currentPrompt.events.length - 1) {
          this._scheduleAutoSimAnswer();
        }
      }
    }, delay);
  }

  _renderHeatmapAndMetrics() {
    const avgEl = this.root.querySelector("#quiz-avg-ms");
    const accEl = this.root.querySelector("#quiz-accuracy");
    if (avgEl) avgEl.textContent = this.stats.overall_avg_ms ? `${this.stats.overall_avg_ms} ms` : "—";
    if (accEl) accEl.textContent = this.stats.total_attempts ? `${this.stats.overall_accuracy}%` : "—";

    // 高低音谱表对比
    const compareEl = this.root.querySelector("#quiz-clef-compare");
    if (compareEl) {
      const treble = this.stats.by_clef?.treble;
      const bass = this.stats.by_clef?.bass;
      const grand = this.stats.by_clef?.grand;
      const rows = [
        { label: "高音谱表", data: treble },
        { label: "低音谱表", data: bass },
        { label: "双行大谱表", data: grand },
      ];
      compareEl.innerHTML = rows
        .map(
          (r) => `
          <div class="clef-row">
            <span class="clef-row__name">${r.label}</span>
            <span class="clef-row__stat tabular">${
              r.data ? `${r.data.avg_ms} ms · ${r.data.accuracy}%（${r.data.attempts} 次）` : "暂无记录"
            }</span>
          </div>`
        )
        .join("");
    }

    // 音位热力图（C2..C6 常用核心单音汇总）
    const heatmapEl = this.root.querySelector("#quiz-heatmap-grid");
    if (heatmapEl) {
      const midiMap = new Map();
      for (const item of this.stats.by_prompt || []) {
        if (Array.isArray(item.midi_notes) && item.midi_notes.length === 1) {
          const m = item.midi_notes[0];
          const prev = midiMap.get(m);
          if (!prev) {
            midiMap.set(m, { attempts: item.attempts, correct: item.correct, sumMs: item.avg_ms * item.attempts, weight: item.weakness_weight });
          } else {
            prev.attempts += item.attempts;
            prev.correct += item.correct;
            prev.sumMs += item.avg_ms * item.attempts;
            prev.weight = Math.max(prev.weight, item.weakness_weight);
          }
        }
      }

      // 渲染自然白键音位 C2(36) .. E6(88)
      const whiteSet = new Set([0, 2, 4, 5, 7, 9, 11]);
      const cells = [];
      for (let m = 36; m <= 84; m++) {
        if (!whiteSet.has(m % 12)) continue;
        const name = midiToNoteName(m);
        const rec = midiMap.get(m);
        let heat = "empty";
        let tip = `${name}：尚未训练`;
        if (rec) {
          const avgMs = Math.round(rec.sumMs / rec.attempts);
          const acc = Math.round((rec.correct / rec.attempts) * 100);
          tip = `${name}：平均 ${avgMs} ms，正确率 ${acc}%（${rec.attempts} 次）`;
          if (acc < 75 || avgMs > 2200) heat = "weak";
          else if (acc < 90 || avgMs > 1350) heat = "mid";
          else heat = "strong";
        }
        cells.push(
          `<button type="button" class="heat-cell heat-cell--${heat}" data-midi="${m}" title="${tip}">${name}</button>`
        );
      }
      heatmapEl.innerHTML = cells.join("");
      heatmapEl.onclick = (e) => {
        const cell = e.target.closest("[data-midi]");
        if (!cell) return;
        const m = Number(cell.dataset.midi);
        this.audio.noteOn(m, 0.72);
        setTimeout(() => this.audio.noteOff(m), 420);
        this.keyboard.flashFeedback(m, "target");
      };
    }

    // Top 弱点列表
    const weakEl = this.root.querySelector("#quiz-weakest-list");
    if (weakEl) {
      const list = this.stats.weakest || [];
      if (list.length === 0) {
        weakEl.innerHTML = `<p class="empty-hint">练满几次后，这里会自动浮现你反应最慢或最易看错的音位。</p>`;
      } else {
        weakEl.innerHTML = list
          .slice(0, 6)
          .map(
            (w) => `
            <div class="weak-row">
              <span class="weak-row__label">${w.note_label}</span>
              <span class="weak-row__meta tabular">${w.avg_ms} ms · ${w.accuracy}%</span>
            </div>`
          )
          .join("");
      }
    }
  }
}
