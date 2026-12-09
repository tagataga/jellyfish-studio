/**
 * 自研高精度 SVG 五线谱渲染器
 * - 专攻识谱特训与乐句渲染：高音谱表 / 低音谱表 / 双行大谱表
 * - 精准绘制 1~3 升降调号、上下加线、临时变音记号、和弦二度错位避让、多音符乐句进度高亮
 */

const LETTER_ORDER = ["C", "D", "E", "F", "G", "A", "B"];

// 调号定义（贴合车尔尼 849 常见调性：C, G, D, A, F, Bb, Eb）
export const KEY_SIGNATURES = {
  C: { label: "C 大调（无升降）", accidentals: [], type: null },
  G: { label: "G 大调（1 升 F#）", accidentals: ["F"], type: "#" },
  D: { label: "D 大调（2 升 F# C#）", accidentals: ["F", "C"], type: "#" },
  A: { label: "A 大调（3 升 F# C# G#）", accidentals: ["F", "C", "G"], type: "#" },
  F: { label: "F 大调（1 降 Bb）", accidentals: ["B"], type: "b" },
  Bb: { label: "Bb 大调（2 降 Bb Eb）", accidentals: ["B", "E"], type: "b" },
  Eb: { label: "Eb 大调（3 降 Bb Eb Ab）", accidentals: ["B", "E", "A"], type: "b" },
};

// 标准调号音位（diatonic step = octave * 7 + letterIdx）
const SHARP_POS_TREBLE = [
  { letter: "F", oct: 5 },
  { letter: "C", oct: 5 },
  { letter: "G", oct: 5 },
];
const SHARP_POS_BASS = [
  { letter: "F", oct: 3 },
  { letter: "C", oct: 3 },
  { letter: "G", oct: 3 },
];
const FLAT_POS_TREBLE = [
  { letter: "B", oct: 4 },
  { letter: "E", oct: 5 },
  { letter: "A", oct: 4 },
];
const FLAT_POS_BASS = [
  { letter: "B", oct: 2 },
  { letter: "E", oct: 3 },
  { letter: "A", oct: 2 },
];

export function diatonicStep(letter, octave) {
  return octave * 7 + LETTER_ORDER.indexOf(letter.toUpperCase());
}

// 基准底线：高音谱表第一线 E4 (step 30)，低音谱表第一线 G2 (step 18)
const TREBLE_BOTTOM_STEP = diatonicStep("E", 4);
const BASS_BOTTOM_STEP = diatonicStep("G", 2);

function svgEl(tag, attrs = {}, text = "") {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text) el.textContent = text;
  return el;
}

/**
 * 渲染五线谱到指定容器
 * @param {HTMLElement} container
 * @param {Object} spec
 * @param {'treble'|'bass'|'grand'} spec.clef
 * @param {string} spec.keySig - 'C'|'G'|'D'|'A'|'F'|'Bb'|'Eb'
 * @param {Array<Object>} spec.events - 每个事件代表一个音符或同时弹奏的和弦：
 *   { notes: [{ letter:'C', octave:4, accidental:''|'#'|'b'|'n', clef:'treble'|'bass', midi:60 }], state:'pending'|'active'|'correct'|'wrong' }
 * @param {boolean} [spec.showGuideHints=false]
 */
export function renderStaffSvg(container, spec) {
  const clefMode = spec.clef || "treble";
  const keySig = KEY_SIGNATURES[spec.keySig] ? spec.keySig : "C";
  const events = spec.events || [];
  const showGuideHints = Boolean(spec.showGuideHints);

  const isGrand = clefMode === "grand";
  const lineGap = 15; // 两条五线谱线间距（半步 = 7.5px）
  const halfGap = lineGap / 2;
  const width = Number(spec.width) || 620;
  const height = isGrand ? 310 : 210;
  const fixedSlots = Number(spec.fixedSlots) || 0;
  const barEvery = Number(spec.barEvery) || 0;

  // 五线谱最底线（第一线）Y 坐标
  const trebleBottomY = isGrand ? 118 : 134;
  const bassBottomY = isGrand ? 242 : 134;

  const staffLeft = 44;
  const staffRight = width - 34;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "staff-svg",
    role: "img",
    "aria-label": "五线谱出题区",
  });

  const stepToY = (clef, letter, octave) => {
    const step = diatonicStep(letter, octave);
    if (clef === "bass") {
      return bassBottomY - (step - BASS_BOTTOM_STEP) * halfGap;
    }
    return trebleBottomY - (step - TREBLE_BOTTOM_STEP) * halfGap;
  };

  // 绘制单组五条线
  const drawFiveLines = (bottomY, clefType) => {
    for (let i = 0; i < 5; i++) {
      const y = bottomY - i * lineGap;
      svg.appendChild(
        svgEl("line", {
          x1: staffLeft,
          y1: y,
          x2: staffRight,
          y2: y,
          class: "staff-line",
        })
      );
    }

    // 辅助参考线提示（可选：高音 G4 第二线，低音 F3 第四线）
    if (showGuideHints) {
      const refIdx = clefType === "bass" ? 3 : 1;
      const refY = bottomY - refIdx * lineGap;
      svg.appendChild(
        svgEl("line", {
          x1: staffLeft,
          y1: refY,
          x2: staffRight,
          y2: refY,
          class: "staff-line staff-line--guide",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: staffRight + 6,
            y: refY + 4,
            class: "staff-guide-label",
          },
          clefType === "bass" ? "F3" : "G4"
        )
      );
    }
  };

  // 绘制大谱表左竖线与大括号
  if (isGrand) {
    drawFiveLines(trebleBottomY, "treble");
    drawFiveLines(bassBottomY, "bass");

    const topY = trebleBottomY - 4 * lineGap;
    const botY = bassBottomY;
    svg.appendChild(
      svgEl("line", {
        x1: staffLeft,
        y1: topY,
        x2: staffLeft,
        y2: botY,
        class: "staff-barline",
      })
    );
    // 优雅大括号曲线
    const midY = (topY + botY) / 2;
    const bx = staffLeft - 8;
    const bracePath = `M ${bx} ${topY} C ${bx - 16} ${topY + 20}, ${bx - 2} ${midY - 20}, ${bx - 14} ${midY} C ${bx - 2} ${midY + 20}, ${bx - 16} ${botY - 20}, ${bx} ${botY}`;
    svg.appendChild(svgEl("path", { d: bracePath, class: "staff-brace" }));
  } else if (clefMode === "bass") {
    drawFiveLines(bassBottomY, "bass");
  } else {
    drawFiveLines(trebleBottomY, "treble");
  }

  // 右侧结束双小节线
  const topLineY = isGrand || clefMode === "treble" ? trebleBottomY - 4 * lineGap : bassBottomY - 4 * lineGap;
  const botLineY = isGrand || clefMode === "bass" ? bassBottomY : trebleBottomY;
  svg.appendChild(
    svgEl("line", {
      x1: staffRight,
      y1: topLineY,
      x2: staffRight,
      y2: botLineY,
      class: "staff-barline",
    })
  );

  // 谱号绘制（纯矢量锚定谱线，跨 Windows / iPad 零字体差异）
  const drawTrebleClef = (bottomY) => {
    const g = svgEl("g", { class: "staff-clef" });
    // 以第二线 G4 为中心精确锚定高音谱号（bottomY - lineGap）
    const gLineY = bottomY - lineGap;
    const x0 = staffLeft + 25;
    const path = [
      `M ${x0 + 2} ${gLineY + 6}`,
      `C ${x0 - 11} ${gLineY + 7}, ${x0 - 14} ${gLineY - 12}, ${x0 + 1} ${gLineY - 14}`,
      `C ${x0 + 14} ${gLineY - 15}, ${x0 + 17} ${gLineY + 6}, ${x0 + 2} ${gLineY + 13}`,
      `C ${x0 - 15} ${gLineY + 20}, ${x0 - 18} ${gLineY - 22}, ${x0 + 5} ${gLineY - 38}`,
      `C ${x0 + 13} ${gLineY - 45}, ${x0 + 11} ${gLineY - 62}, ${x0 + 3} ${gLineY - 64}`,
      `C ${x0 - 4} ${gLineY - 64}, ${x0 - 5} ${gLineY - 46}, ${x0 - 1} ${gLineY - 22}`,
      `L ${x0 + 4} ${gLineY + 24}`,
      `C ${x0 + 5} ${gLineY + 34}, ${x0 - 3} ${gLineY + 38}, ${x0 - 8} ${gLineY + 33}`,
    ].join(" ");
    g.appendChild(svgEl("path", { d: path, class: "staff-clef-stroke" }));
    g.appendChild(svgEl("circle", { cx: x0 - 8, cy: gLineY + 31, r: 3.1, class: "staff-clef-fill" }));
    svg.appendChild(g);
  };

  const drawBassClef = (bottomY) => {
    const g = svgEl("g", { class: "staff-clef" });
    // 纯矢量低音谱号，避免部分 Windows 字体对 𝄢 垂直偏移不一致
    const fLineY = bottomY - 3 * lineGap; // 第四线 F3
    const x0 = staffLeft + 18;
    g.appendChild(svgEl("circle", { cx: x0, cy: fLineY, r: 4.6, class: "staff-clef-fill" }));
    const curve = `M ${x0 - 2} ${fLineY} C ${x0 - 3} ${fLineY - 16}, ${x0 + 23} ${fLineY - 20}, ${x0 + 24} ${fLineY + 2} C ${x0 + 25} ${fLineY + 22}, ${x0 + 7} ${fLineY + 34}, ${x0 - 4} ${fLineY + 40}`;
    g.appendChild(svgEl("path", { d: curve, class: "staff-clef-stroke" }));
    // F3 线上下两点
    g.appendChild(svgEl("circle", { cx: x0 + 32, cy: fLineY - halfGap, r: 2.7, class: "staff-clef-fill" }));
    g.appendChild(svgEl("circle", { cx: x0 + 32, cy: fLineY + halfGap, r: 2.7, class: "staff-clef-fill" }));
    svg.appendChild(g);
  };

  if (isGrand) {
    drawTrebleClef(trebleBottomY);
    drawBassClef(bassBottomY);
  } else if (clefMode === "bass") {
    drawBassClef(bassBottomY);
  } else {
    drawTrebleClef(trebleBottomY);
  }

  // 绘制调号
  const keyInfo = KEY_SIGNATURES[keySig];
  let notesStartX = staffLeft + 74;
  if (keyInfo.accidentals.length > 0) {
    const drawKeySigForClef = (clefType) => {
      const positions =
        keyInfo.type === "#"
          ? clefType === "bass"
            ? SHARP_POS_BASS
            : SHARP_POS_TREBLE
          : clefType === "bass"
            ? FLAT_POS_BASS
            : FLAT_POS_TREBLE;
      const symbol = keyInfo.type === "#" ? "♯" : "♭";
      for (let i = 0; i < keyInfo.accidentals.length; i++) {
        const pos = positions[i];
        const y = stepToY(clefType, pos.letter, pos.oct);
        const x = staffLeft + 74 + i * 15;
        svg.appendChild(
          svgEl(
            "text",
            {
              x,
              y: y + (keyInfo.type === "#" ? 8 : 6),
              class: "staff-accidental staff-accidental--key",
            },
            symbol
          )
        );
      }
    };
    if (isGrand) {
      drawKeySigForClef("treble");
      drawKeySigForClef("bass");
    } else {
      drawKeySigForClef(clefMode);
    }
    notesStartX = staffLeft + 74 + keyInfo.accidentals.length * 15 + 22;
  }

  // 计算每个事件的水平位置（支持固定槽位从左到右自然落笔，满槽滚动）
  const usableW = staffRight - notesStartX - 30;
  const count = Math.max(1, events.length);
  const slotTotal = fixedSlots > 1 ? Math.max(fixedSlots, count) : count;

  events.forEach((ev, idx) => {
    const cx =
      fixedSlots > 1
        ? notesStartX + 30 + ((usableW - 44) * idx) / (slotTotal - 1)
        : count === 1
          ? notesStartX + usableW * 0.44
          : notesStartX + 34 + (usableW - 68) * (idx / (count - 1));

    // 可选自动小节线（例如每 4 个和弦/音符画一条极简小节竖线）
    if (barEvery > 0 && idx > 0 && idx % barEvery === 0) {
      const prevCx =
        fixedSlots > 1
          ? notesStartX + 30 + ((usableW - 44) * (idx - 1)) / (slotTotal - 1)
          : notesStartX + 34 + (usableW - 68) * ((idx - 1) / (count - 1));
      const barX = (prevCx + cx) / 2;
      svg.appendChild(
        svgEl("line", {
          x1: barX,
          y1: topLineY,
          x2: barX,
          y2: botLineY,
          class: "staff-barline staff-barline--measure",
        })
      );
    }

    const state = ev.state || "active";
    const group = svgEl("g", { class: `staff-event staff-event--${state}` });

    // 多音符乐句时为当前目标位置添加柔和指示竖光带
    if (count > 1 && state === "active") {
      group.appendChild(
        svgEl("rect", {
          x: cx - 22,
          y: topLineY - 26,
          width: 44,
          height: botLineY - topLineY + 52,
          rx: 8,
          class: "staff-active-halo",
        })
      );
    }

    // 按音高排序，处理同谱表内二度紧邻错位
    const notesByClef = { treble: [], bass: [] };
    for (const n of ev.notes || []) {
      const c = isGrand ? n.clef || (n.midi >= 60 ? "treble" : "bass") : clefMode;
      notesByClef[c].push({ ...n, clef: c, step: diatonicStep(n.letter, n.octave) });
    }

    for (const c of ["treble", "bass"]) {
      const list = notesByClef[c].sort((a, b) => a.step - b.step);
      if (list.length === 0) continue;

      const bottomStep = c === "bass" ? BASS_BOTTOM_STEP : TREBLE_BOTTOM_STEP;
      const topStep = bottomStep + 8;

      // 计算符头水平偏移（相邻二度错开）
      let prevOffset = false;
      for (let i = 0; i < list.length; i++) {
        if (i > 0 && list[i].step - list[i - 1].step === 1 && !prevOffset) {
          list[i].xShift = 16;
          prevOffset = true;
        } else {
          list[i].xShift = 0;
          prevOffset = false;
        }
      }

      // 绘制加线（去重）
      const ledgerSteps = new Set();
      for (const n of list) {
        if (n.step <= bottomStep - 2) {
          for (let s = bottomStep - 2; s >= n.step; s -= 2) ledgerSteps.add(s);
        } else if (n.step >= topStep + 2) {
          for (let s = topStep + 2; s <= n.step; s += 2) ledgerSteps.add(s);
        }
      }
      for (const s of ledgerSteps) {
        const ly = (c === "bass" ? bassBottomY : trebleBottomY) - (s - bottomStep) * halfGap;
        const maxShift = list.some((n) => n.xShift > 0) ? 16 : 0;
        group.appendChild(
          svgEl("line", {
            x1: cx - 16,
            y1: ly,
            x2: cx + 16 + maxShift,
            y2: ly,
            class: "staff-ledger",
          })
        );
      }

      // 绘制符干（取平均音位决定朝上或朝下）
      const midStaffStep = bottomStep + 4;
      const avgStep = list.reduce((acc, n) => acc + n.step, 0) / list.length;
      const stemUp = avgStep < midStaffStep;
      const lowestY = stepToY(c, list[0].letter, list[0].octave);
      const highestY = stepToY(c, list[list.length - 1].letter, list[list.length - 1].octave);
      const stemLen = 46;
      const stemX = stemUp ? cx + 8.5 : cx - 8.5;
      const stemY1 = stemUp ? lowestY - 2 : highestY + 2;
      const stemY2 = stemUp ? highestY - stemLen : lowestY + stemLen;

      group.appendChild(
        svgEl("line", {
          x1: stemX,
          y1: stemY1,
          x2: stemX,
          y2: stemY2,
          class: "staff-stem",
        })
      );

      // 绘制临时变音记号与椭圆符头
      list.forEach((n, ni) => {
        const ny = stepToY(c, n.letter, n.octave);
        const nx = cx + n.xShift;

        if (n.accidental) {
          const sym = n.accidental === "#" ? "♯" : n.accidental === "b" ? "♭" : "♮";
          const accX = cx - 25 - (ni % 2) * 11;
          group.appendChild(
            svgEl(
              "text",
              {
                x: accX,
                y: ny + (n.accidental === "#" ? 8 : 6),
                class: "staff-accidental staff-accidental--note",
              },
              sym
            )
          );
        }

        group.appendChild(
          svgEl("ellipse", {
            cx: nx,
            cy: ny,
            rx: 9.6,
            ry: 6.9,
            transform: `rotate(-18 ${nx} ${ny})`,
            class: "staff-notehead",
          })
        );
      });
    }

    svg.appendChild(group);
  });

  container.replaceChildren();
  container.appendChild(svg);
}
