import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACK_H, BLACK_W, BLACK_KEY_OFFSETS, VELOCITY_TIERS,
  KeyboardGeometry, normYAtVelocity, velocityAtNormY,
} from '../web/js/core/keyboard-geometry.js';

function geometry(range = [60, 62], width = 200) {
  const g = new KeyboardGeometry();
  g.updateViewport({ mode: 'zoom', trackRects: [{ left: 0, top: 0, width, height: 100, range }] });
  return g;
}

const notes = (hits) => hits.map(({ midi }) => midi).sort((a, b) => a - b);

test('52 white keys across the full 88-key range, in order', () => {
  const g = geometry([21, 108], 520);
  const whites = Array.from({ length: 88 }, (_, i) => i + 21)
    .filter((midi) => [0, 2, 4, 5, 7, 9, 11].includes(midi % 12));
  assert.equal(whites.length, 52);
  assert.deepEqual(whites.map((_, i) => g.hitTest(i * 10 + 5, 90)[0].midi), whites);
});

test('viewport offsets and scrolling apply once, with half-open bounds', () => {
  const g = new KeyboardGeometry();
  g.updateViewport({ mode: 'zoom', scrollLeft: 300,
    trackRects: [{ left: -300, top: 10, width: 520, height: 100, range: [21, 108] }] });
  assert.deepEqual(notes(g.hitTest(-295, 95)), [21]);
  assert.deepEqual(notes(g.hitTest(215, 95)), [108]);
  for (const [x, y] of [[220, 95], [-301, 95], [-295, 110], [-295, 9]]) {
    assert.deepEqual(g.hitTest(x, y), []);
  }
});

test('black keys use the shifted center and end at BLACK_H', () => {
  const g = geometry();
  assert.equal(BLACK_W, 0.60);
  assert.equal(BLACK_H, 0.63);
  assert.equal(BLACK_KEY_OFFSETS[1], -0.075);
  assert.deepEqual(notes(g.hitTest(92.5, 62.99)), [61]);
  assert.ok(!notes(g.hitTest(92.5, 63)).includes(61));
  assert.deepEqual(notes(g.hitTest(55, 35)), [60, 61]);
});

test('dual88 rows share 29 columns and the lower six-column gap does not hit', () => {
  const g = new KeyboardGeometry();
  g.updateViewport({ mode: 'dual88', trackRects: [
    { left: 10, top: 0, width: 580, height: 100, range: [60, 108] },
    { left: 10, top: 100, width: 580, height: 100, range: [21, 59] },
  ] });
  assert.deepEqual(notes(g.hitTest(20, 90)), [60]);
  assert.deepEqual(g.hitTest(129, 180), []);
  assert.deepEqual(notes(g.hitTest(140, 180)), [21]);
  assert.deepEqual(notes(g.hitTest(147, 110)), [21, 22]);
  assert.deepEqual(notes(g.hitTest(580, 180)), [59]);
});

test('portrait dual88 keeps single-note space on thin black and white keys', () => {
  const g = new KeyboardGeometry();
  g.updateViewport({ mode: 'dual88', trackRects: [
    { left: 0, top: 0, width: 319, height: 100, range: [60, 108] },
    { left: 0, top: 100, width: 319, height: 100, range: [21, 59] },
  ] });
  assert.deepEqual(notes(g.hitTest(9, 30)), [61]);
  assert.deepEqual(notes(g.hitTest(8, 85)), [60]);
  assert.deepEqual(notes(g.hitTest(11, 85)), [60, 62]);
  assert.deepEqual(notes(g.hitTest(69, 185)), [21]);
  assert.deepEqual(notes(g.hitTest(314, 85)), [108]);
});

test('velocity uses full white height and provides threshold inverses', () => {
  const g = geometry();
  assert.equal(g.hitTest(15, 50)[0].normY, 0.5);
  for (const vel of [0.45, 0.80]) {
    assert.ok(Math.abs(velocityAtNormY(normYAtVelocity(vel)) - vel) < 1e-9);
  }
});

test('black and white keys share the full curve at equal relative depths', () => {
  const g = geometry();
  const tier = vel => vel < VELOCITY_TIERS.ppMax ? 'pp' : vel > VELOCITY_TIERS.ffMin ? 'ff' : 'mf';
  for (const [depth, expected] of [[0, 'pp'], [0.25, 'pp'], [0.5, 'mf'], [0.9, 'ff'], [0.999, 'ff']]) {
    const [white] = g.hitTest(15, 100 * depth);
    const [black] = g.hitTest(92.5, 100 * BLACK_H * depth);
    assert.equal(black.midi, 61);
    assert.ok(Math.abs(black.normY - depth) < 1e-12);
    assert.ok(Math.abs(black.vel - white.vel) < 1e-12);
    assert.equal(tier(black.vel), expected);
  }
  assert.equal(g.hitTest(92.5, 63)[0].normY, BLACK_H);
});

test('black/white pairs interpolate continuously across both edges, only when enabled', () => {
  const g = geometry();
  for (const [edge, direction] of [[62.5, 1], [122.5, -1]]) {
    for (const distance of [-14, -7, 0, 7, 14]) {
      const x = edge + direction * distance;
      const [a, b] = g.hitTest(x, 56.7);
      const expected = 0.567 + (0.9 - 0.567) * (distance + 14) / 28;
      assert.ok(Math.abs(a.normY - expected) < 1e-12);
      assert.equal(a.normY, b.normY);
      assert.equal(a.vel, b.vel);
      assert.equal(a.vel, velocityAtNormY(a.normY));
      const single = g.hitTest(x, 56.7, undefined, 0, false);
      assert.equal(single.length, 1);
      assert.ok(Math.abs(single[0].normY - (a.midi === 61 ? 0.9 : 0.567)) < 1e-12);
    }
  }
  const held = new Map([[61, 10]]);
  assert.deepEqual(notes(g.hitTest(120, 56.7, held, 54)), [61]);
  assert.deepEqual(notes(g.hitTest(120, 56.7, held, 55)), [61, 62]);
  assert.equal(g.hitTest(142, 50, new Set([61, 62]))[0].normY, 0.5);
  assert.equal(geometry([64, 65]).hitTest(100, 50)[0].normY, 0.5);
});

test('white/white seam uses distinct enter and exit thresholds', () => {
  const g = geometry([64, 65]);
  assert.deepEqual(notes(g.hitTest(90, 25)), [64, 65]);
  assert.deepEqual(notes(g.hitTest(81, 25)), [64]);
  assert.deepEqual(notes(g.hitTest(81, 25, new Set([64, 65]))), [64, 65]);
  assert.deepEqual(notes(g.hitTest(76, 25, new Set([64, 65]))), [64]);
});

test('black/white seam uses its own thresholds and equal velocity', () => {
  const g = geometry();
  const hits = g.hitTest(126, 35);
  assert.deepEqual(notes(hits), [61, 62]);
  assert.equal(hits[0].vel, hits[1].vel);
  assert.equal(hits[0].normY, hits[1].normY);
  assert.deepEqual(notes(g.hitTest(142, 35)), [62]);
  assert.deepEqual(notes(g.hitTest(142, 35, new Set([61, 62]))), [61, 62]);
  assert.deepEqual(notes(g.hitTest(146, 35, new Set([61, 62]))), [62]);
});

test('narrow-key seams honor the pixel floors', () => {
  const white = geometry([64, 65], 20);
  assert.deepEqual(notes(white.hitTest(7, 30)), [64, 65]);
  assert.deepEqual(notes(white.hitTest(4, 30)), [64]);
  assert.deepEqual(notes(white.hitTest(4, 30, new Set([64, 65]))), [64, 65]);
  const black = geometry([60, 62], 40);
  assert.deepEqual(notes(black.hitTest(27.4, 30)), [61, 62]);
  assert.deepEqual(notes(black.hitTest(30, 30)), [62]);
  assert.deepEqual(notes(black.hitTest(30, 30, new Set([61, 62]))), [61, 62]);
});

test('45ms cooldown gates only a new neighboring note, not the held pair', () => {
  const g = geometry([64, 65]);
  assert.deepEqual(notes(g.hitTest(90, 25, new Map([[64, 10]]), 54)), [64]);
  assert.deepEqual(notes(g.hitTest(90, 25, new Map([[64, 10]]), 55)), [64, 65]);
  assert.deepEqual(notes(g.hitTest(81, 25, new Map([[64, 10], [65, 11]]), 12)), [64, 65]);
  assert.deepEqual(notes(g.hitTest(109, 25, new Map([[64, 10]]), 15)), [64, 65]);
});
