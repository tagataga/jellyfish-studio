export { midiToNoteName, PEDAL_ZONES, VELOCITY_TIERS } from "./audio-engine.js";

export const BLACK_W = 0.60;
export const BLACK_H = 0.63;
export const BLACK_KEY_OFFSETS = Object.freeze({ 1: -0.075, 3: 0.075, 6: -0.095, 8: 0, 10: 0.095 });

const WHITE_PC = new Set([0, 2, 4, 5, 7, 9, 11]);

export function velocityAtNormY(y) {
  const c = Math.min(1, Math.max(0.02, y));
  return 0.16 + 0.82 * Math.pow(c, 0.96);
}

export function normYAtVelocity(vel) {
  const nv = Math.min(1, Math.max(Math.pow(0.02, 0.96), (vel - 0.16) / 0.82));
  return Math.pow(nv, 1 / 0.96);
}

const pairLimit = (black, width, held, scale) => black
  ? Math.max(width * (held ? 0.22 : 0.14), (held ? 6 : 3) * scale)
  : Math.max(width * (held ? 0.23 : 0.15), (held ? 7 : 4) * scale);

export class KeyboardGeometry {
  tracks = [];

  // The supplied rect is already viewport-relative, including any scroll.
  updateViewport({ mode, trackRects }) {
    this.tracks = trackRects.map(({ left, top, width, height, range: [startMidi, endMidi] }) => {
      const whites = [];
      for (let m = startMidi; m <= endMidi; m++) {
        if (WHITE_PC.has(m % 12)) whites.push(m);
      }
      const pad = mode === 'dual88' && startMidi === 21 ? 6 : 0;
      const whiteWidth = width / (mode === 'dual88' ? 29 : whites.length);
      const blackBySeam = new Map();
      for (let i = 1; i < whites.length; i++) {
        if (whites[i] - whites[i - 1] !== 2) continue;
        const midi = whites[i] - 1;
        const seam = pad + i;
        const center = left + (seam + BLACK_KEY_OFFSETS[midi % 12]) * whiteWidth;
        const half = BLACK_W * whiteWidth / 2;
        blackBySeam.set(seam, { midi, left: center - half, right: center + half });
      }
      // 竖屏双排白键可窄至 11px，按原 26px 白键比例缩小双键触发区，保留单音落指空间。
      const seamScale = mode === 'dual88' ? Math.min(1, whiteWidth / 26) : 1;
      return { left, top, width, height, whites, pad, whiteWidth, blackBySeam, seamScale };
    });
  }

  // A Map carries per-pointer onset timestamps; a Set carries membership only.
  hitTest(x, y, prevSet, now, splitKey = true) {
    for (const { left, top, width, height, whites, pad, whiteWidth, blackBySeam, seamScale } of this.tracks) {
      if (!(x >= left && x < left + width && y >= top && y < top + height)) continue;
      const col = Math.floor((x - left) / whiteWidth);
      const i = col - pad;
      if (i < 0 || i >= whites.length) continue;
      const whiteY = (y - top) / height;
      const leftBlack = whiteY < BLACK_H ? blackBySeam.get(col) : undefined;
      const rightBlack = whiteY < BLACK_H ? blackBySeam.get(col + 1) : undefined;
      const xInBlack = (key) => key && x >= key.left && x < key.right;
      const blackOnLeft = xInBlack(leftBlack);
      const black = blackOnLeft ? leftBlack : xInBlack(rightBlack) ? rightBlack : undefined;
      const primary = black?.midi ?? whites[i];
      const blackY = (y - top) / (height * BLACK_H);
      let neighbor;
      let best = Infinity;
      const consider = (midi, edge, blackPair) => {
        if (!splitKey || midi === undefined) return;
        const distance = Math.abs(x - edge);
        const held = prevSet?.has(primary) && prevSet.has(midi);
        if (distance >= best || distance > pairLimit(blackPair, whiteWidth, held, seamScale)) return;
        if (prevSet instanceof Map && !prevSet.has(midi) && Number.isFinite(now)) {
          for (const onset of prevSet.values()) {
            if (Number.isFinite(onset) && now >= onset && now - onset < 45) return;
          }
        }
        best = distance;
        neighbor = midi;
      };
      if (black) {
        const j = blackOnLeft ? i - 1 : i;
        consider(whites[j], black.left, true);
        consider(whites[j + 1], black.right, true);
      } else {
        consider(leftBlack?.midi ?? whites[i - 1], leftBlack?.right ?? left + col * whiteWidth, Boolean(leftBlack));
        consider(rightBlack?.midi ?? whites[i + 1], rightBlack?.left ?? left + (col + 1) * whiteWidth, Boolean(rightBlack));
      }
      let normY = black ? blackY : whiteY;
      if (neighbor !== undefined && (black || !WHITE_PC.has(neighbor % 12))) {
        // 两音共享落指力度。横跨进入区时从白键深度过渡到黑键深度，迟滞区保持端点值。
        const fraction = Math.min(1, best / pairLimit(true, whiteWidth, false, seamScale));
        const weight = (1 + (black ? fraction : -fraction)) / 2;
        normY = whiteY + (blackY - whiteY) * weight;
      }
      const vel = velocityAtNormY(normY);
      const hits = [{ midi: primary, vel, normY }];
      if (neighbor !== undefined) hits.push({ midi: neighbor, vel, normY });
      return hits;
    }
    return [];
  }
}

