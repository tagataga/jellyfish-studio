import { diatonicStep, SIGNATURES } from "../core/notation.js";

// Greedy columns for seconds, unisons and larger chromatic clusters.
export function layoutChord(list) {
  const heads = [], signs = [];
  function column(columns, step, gap) {
    let i = columns.findIndex(previous => step - previous >= gap);
    if (i < 0) i = columns.length;
    columns[i] = step;
    return i;
  }
  for (const [i, n] of list.entries()) {
    n.xShift = column(heads, n.step, 2) * 15.6;
    if (list[i - 1]?.step === n.step || list[i + 1]?.step === n.step) {
      n.accidental ||= n.alter || "n";
    }
    if (n.accidental) {
      n.signColumn = column(signs, n.step, 4);
      // On the same line, order the signs left-to-right like the heads.
      const prev = list[i - 1];
      if (prev?.step === n.step && prev.xShift < n.xShift) {
        [prev.signColumn, n.signColumn] = [n.signColumn, prev.signColumn];
      }
    }
  }
  return heads.length;
}

function placeEvent(event, clefMode) {
  const parts = { bass: [], treble: [] };
  for (const n of event.notes) {
    const c = clefMode === "grand" ? n.clef : clefMode;
    parts[c].push({ ...n, step: diatonicStep(n.letter, n.octave) });
  }
  let left = 14, right = 16;
  for (const notes of Object.values(parts)) {
    notes.sort((a, b) => a.step - b.step);
    const columns = layoutChord(notes);
    right = Math.max(right, (columns - 1) * 15.6 + (event.dotted ? 21 : 14));
    for (const n of notes) {
      if (n.accidental) left = Math.max(left, 26 + n.signColumn * 15);
    }
  }
  return { parts, left, right };
}

function restPath(value, x, y) {
  if (value <= 2) return `M${x - 8} ${y - (value === 1 ? 15 : 7)}h16v7h-16Z`;
  if (value === 4) return `M${x - 5} ${y - 21}l11 13 -6 10 7 10q-18 -7 -7 10q-15 -13 1 -14l-7 -8 6 -10Z`;
  const flags = Math.log2(value / 4);
  let d = `M${x + 6} ${y - 10}l-7 ${20 + 7 * (flags - 1)}h-2l7 -20Z`;
  for (let i = 0; i < flags; i++) {
    d += `M${x + 6 - i * 2} ${y - 10 + 7 * i}q-10 10 -14 3a3 3 0 1 1 6 -1q2 1 8 -2Z`;
  }
  return d;
}

function drawOctaves(svg, events, positions, top, bottom) {
  let d = "";
  for (const clef of ["treble", "bass"]) {
    for (let i = 0; i < events.length; i++) {
      const shift = events[i].shifts?.[clef];
      if (!shift) continue;
      const first = i;
      const x = positions[i].x - (shift === 2 ? 16 : 12);
      while (events[i + 1]?.shifts?.[clef] === shift) i++;
      const end = positions[i].x + positions[i].right + 6;
      const y = shift > 0 ? top + 12 : bottom - 12;
      svg.appendChild(svgEl("text", { x, y: y + 4, class: "staff-ottava" },
        shift === 2 ? "15ma" : shift === 1 ? "8va" : "8vb"));
      const start = x + (shift === 2 ? 39 : 29);
      if (i !== first) d += `M${start} ${y}H${end}v${shift > 0 ? 6 : -6}`;
    }
  }
  if (d) svg.appendChild(svgEl("path", { class: "staff-extension", d }));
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

export function renderStaffSvg(container, spec) {
  const clefMode = spec.clef || "treble";
  const keyInfo = SIGNATURES[spec.keySig || "C"];
  const events = spec.events || [];
  const showGuideHints = Boolean(spec.showGuideHints);

  const isGrand = clefMode === "grand";
  const lineGap = 15; // 两条五线谱线间距（半步 = 7.5px）
  const halfGap = lineGap / 2;
  const positions = events.map(ev => placeEvent(ev, clefMode));
  const slots = Math.max(spec.fixedSlots || 0, events.length, 1);
  const firstX = 132 + keyInfo.accidentals.length * 14 + (spec.signature ? 32 : 0);
  const width = Math.max(spec.width || 620, firstX + 34 + slots * 56);
  const slot = (width - firstX - 34) / slots;
  let cursor = firstX;
  for (const pos of positions) {
    pos.x = cursor + Math.max(slot / 2, pos.left + 8);
    cursor = Math.max(cursor + slot, pos.x + pos.right + 8);
  }
  let top = -20, bottom = isGrand ? 326 : 210;

  // 五线谱最底线（第一线）Y 坐标
  const trebleBottomY = isGrand ? 118 : 134;
  const bassBottomY = isGrand ? 242 : 134;

  const staffLeft = 44;
  const staffRight = Math.max(width - 34, cursor);

  const svg = svgEl("svg", {
    class: "staff-svg",
    role: "img",
    "aria-label": spec.label || "♫",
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
    const d = Array.from({ length: 5 }, (_, i) =>
      `M${staffLeft} ${bottomY - i * lineGap}H${staffRight}`).join("");
    svg.appendChild(svgEl("path", { d, class: "staff-line" }));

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

  const clefs = isGrand ? ["treble", "bass"] : [clefMode];
  const sharp = keyInfo.type === "#";
  const letters = [...keyInfo.accidentals];
  for (const c of clefs) {
    const base = c === "bass" ? 3 : 5;
    if (letters.length) {
      const octaves = sharp ? [0, 0, 0, 0, -1, 0] : [-1, 0, -1, 0, -1];
      svg.appendChild(svgEl("text", {
        x: letters.map((_, i) => 108 + i * 14).join(" "),
        y: letters.map((letter, i) => stepToY(c, letter, base + octaves[i]) + 7).join(" "),
        class: "staff-accidental staff-accidental--key",
      }, (sharp ? "♯" : "♭").repeat(letters.length)));
    }
    if (spec.signature) {
      const y = c === "bass" ? bassBottomY : trebleBottomY;
      for (const [i, value] of [spec.signature.beats, spec.signature.unit].entries()) {
        svg.appendChild(svgEl("text", { x: firstX - 25, y: y - 35 + i * 30,
          "text-anchor": "middle", class: "staff-meter" }, String(value)));
      }
    }
  }

  let measures = "", ledgers = "", stems = "", flags = "", dots = "", ties = "";
  events.forEach((ev, idx) => {
    const { x: cx, parts, left, right } = positions[idx];
    if (idx && ev.barStart) {
      const prev = positions[idx - 1];
      const barX = (prev.x + prev.right + cx - left) / 2;
      measures += `M${barX} ${topLineY}V${botLineY}`;
    }

    const state = ev.state || "pending";
    const signs = [];
    let heads = "";
    const headClass = ev.value <= 2 ? "staff-notehead staff-hollow" : "staff-notehead";
    const group = svgEl("g", { class: `staff-event staff-event--${state}` });

    // 多音符乐句时为当前目标位置添加柔和指示竖光带
    if (events.length > 1 && state === "active") {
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

    if (ev.rest) {
      const y = trebleBottomY - 30;
      group.appendChild(svgEl("path", { class: "staff-rest", d: restPath(ev.value, cx, y) }));
      if (ev.dotted) dots += `M${cx + 13} ${y - 7.5}h.1`;
    }

    for (const c of clefs) {
      const list = parts[c];
      if (list.length === 0) continue;

      const bottomStep = c === "bass" ? BASS_BOTTOM_STEP : TREBLE_BOTTOM_STEP;
      const topStep = bottomStep + 8;

      const maxShift = Math.max(...list.map(n => n.xShift));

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
        ledgers += `M${cx - 12} ${ly}h${24 + maxShift}`;
      }

      // 绘制符干（取平均音位决定朝上或朝下）
      const midStaffStep = bottomStep + 4;
      const avgStep = list.reduce((acc, n) => acc + n.step, 0) / list.length;
      const stemUp = avgStep < midStaffStep;
      const lowestY = stepToY(c, list[0].letter, list[0].octave);
      const highestY = stepToY(c, list[list.length - 1].letter, list[list.length - 1].octave);
      const stemLen = 46;
      const stemX = cx + (stemUp || maxShift ? 7.4 : -7.4);
      const stemY1 = stemUp ? lowestY - 1 : highestY + 1;
      const stemY2 = stemUp ? highestY - stemLen : lowestY + stemLen;
      const value = ev.value || 4;
      top = Math.min(top, highestY - 40, stemY2 - 10);
      bottom = Math.max(bottom, lowestY + 40, stemY2 + 10);
      if (value !== 1) {
        stems += `M${stemX} ${stemY1}V${stemY2}`;
        const dir = stemUp ? 1 : -1;
        for (let f = 8, i = 0; f <= value; f *= 2, i++) {
          flags += `M${stemX} ${stemY2 + dir * i * 8}q16 ${dir * 11} 10 ${dir * 24}q2 ${dir * -10} -10 ${dir * -16}Z`;
        }
      }
      const edge = (stemUp ? lowestY + 9 : highestY - 9);
      const bend = stemUp ? 11 : -11;
      if (ev.tied && !idx) {
        ties += `M${cx - left - 6} ${edge}q8 ${bend} ${left + 1} 0`;
      }
      if (ev.tieNext) {
        const from = cx + maxShift + 5;
        const to = (positions[idx + 1]?.x ?? staffRight) - 6;
        ties += `M${from} ${edge}Q${(from + to) / 2} ${edge + bend} ${to} ${edge}`;
      }

      // 绘制临时变音记号与椭圆符头
      list.forEach(n => {
        const ny = stepToY(c, n.letter, n.octave);
        const nx = cx + n.xShift;

        if (n.accidental) {
          const sym = n.accidental === "#" ? "♯" : n.accidental === "b" ? "♭" : "♮";
          signs.push({ x: cx - 24 - n.signColumn * 15, y: ny + (n.accidental === "#" ? 8 : 6), sym });
        }

        if (ev.dotted) dots += `M${cx + right - 4} ${ny - (n.step % 2 ? 0 : halfGap)}h.1`;
        // Batch completed chords into one path. A pair of rotated half
        // ellipses uses the same radii and angle as the active noteheads.
        if (state === "pending" && ev.notes.length > 1) {
          heads += `M${nx - 7.34} ${ny + 1.967}a7.6 5.35 -15 1 0 14.68 -3.934a7.6 5.35 -15 1 0 -14.68 3.934Z`;
        } else {
          group.appendChild(svgEl("ellipse", {
            cx: nx, cy: ny, rx: 7.6, ry: 5.35,
            transform: `rotate(-15 ${nx} ${ny})`, class: headClass,
          }));
        }
      });
    }

    if (heads) group.appendChild(svgEl("path", { d: heads, class: headClass }));
    if (signs.length) group.appendChild(svgEl("text", {
      x: signs.map(s => s.x).join(" "), y: signs.map(s => s.y).join(" "),
      class: "staff-accidental staff-accidental--note",
    }, signs.map(s => s.sym).join("")));
    svg.appendChild(group);
  });

  if (measures) svg.prepend(svgEl("path", { d: measures, class: "staff-barline staff-barline--measure" }));
  if (ledgers) svg.prepend(svgEl("path", { d: ledgers, class: "staff-ledger" }));
  for (const [className, d] of [["staff-stem", stems], ["staff-flag", flags], ["staff-dot", dots], ["staff-tie", ties]]) {
    if (d) svg.appendChild(svgEl("path", { class: className, d }));
  }
  drawOctaves(svg, events, positions, top, bottom);
  svg.setAttribute("viewBox", `0 ${top} ${staffRight + 34} ${bottom - top}`);
  container.replaceChildren(svg);
}
