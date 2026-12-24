import test from "node:test";
import assert from "node:assert/strict";
import { PianoAudioEngine } from "../web/js/core/audio-engine.js";
import { PianoController } from "../web/js/core/piano-controller.js";
import { MidiBridge } from "../web/js/midi-bridge.js";
import { bindInstrumentRelease } from "../web/js/ui/lifecycle.js";

function clockFixture(t) {
  let callback;
  const timers = t.mock.method(globalThis, "setTimeout", fn => {
    callback = fn;
    return 1;
  });
  const calls = [];
  const ctx = {
    state: "running",
    currentTime: 10,
    async suspend() {
      calls.push("suspend");
      this.state = "suspended";
    },
    async resume() {
      calls.push("resume");
      this.state = "running";
    },
  };
  const engine = new PianoAudioEngine();
  engine.ctx = ctx;
  return { engine, ctx, calls, timers, expire: () => callback() };
}

test("播放首音尚未排程时，时钟停走只触发一次恢复", async t => {
  const { engine, calls, timers, expire } = clockFixture(t);
  const controller = { audio: engine };
  const now = () => PianoController.prototype.playbackNow.call(controller);

  assert.equal(now(), 10);
  assert.equal(now(), 10);
  assert.equal(timers.mock.callCount(), 1);
  expire();
  now();
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(calls, ["suspend", "resume"]);
  assert.equal(engine.clockDelta, 0);
  assert.equal(engine.clockRecovering, false);
  assert.equal(engine.clockRecoveries, 1);
  now();
  assert.equal(timers.mock.callCount(), 1);
});

test("时钟正常推进时不打断音频", t => {
  const { engine, ctx, calls, expire } = clockFixture(t);
  engine.watchClock();
  ctx.currentTime += 0.5;
  expire();
  assert.equal(engine.clockDelta, 0.5);
  assert.deepEqual(calls, []);
});

test("检测窗口内发生真实中断时不执行 suspend", t => {
  const { engine, ctx, calls, expire } = clockFixture(t);
  engine.watchClock();
  ctx.state = "interrupted";
  expire();
  assert.deepEqual(calls, []);
});

test("恢复失败会记录错误，释放互斥状态", async t => {
  const { engine, ctx } = clockFixture(t);
  ctx.resume = async () => { throw new DOMException("gesture", "NotAllowedError"); };
  await engine.recoverClock(ctx);
  assert.equal(engine.clockError, "NotAllowedError");
  assert.equal(engine.clockRecovering, false);
});

function backgroundFixture(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const ctx = {
    currentTime: 1, sampleRate: 1000, state: "running",
    createDynamicsCompressor: () => ({
      threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {},
    }),
    createGain: () => ({ gain: {}, connect() {} }),
    createConvolver: () => ({ connect() {} }),
    createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }),
    async suspend() { calls.push("suspend"); this.state = "suspended"; },
    async resume() { calls.push("resume"); this.state = "running"; },
  };
  const engine = new PianoAudioEngine({ context: ctx });
  engine.ensureContext();
  const controller = new PianoController(engine);
  return { engine, controller, ctx, calls };
}

test("后台中断只报告状态，不自动恢复；返回前台后恢复正常中断处理", t => {
  const { engine, controller, ctx, calls } = backgroundFixture(t);
  const states = [];
  engine.addEventListener("audio:status", event => states.push(event.detail.state));
  assert.equal(controller.needsResume(), false);
  controller.suspendForBackground();
  assert.equal(ctx.state, "suspended");
  assert.equal(controller.needsResume(), true);
  ctx.onstatechange();
  ctx.state = "interrupted";
  ctx.onstatechange();
  assert.equal(controller.ensureRunning(), ctx);
  engine.noteOn(60);
  assert.deepEqual(states, ["suspended", "interrupted"]);
  assert.deepEqual(calls, ["suspend"]);

  controller.resumeFromBackground();
  assert.equal(engine.backgrounded, false);
  assert.equal(ctx.state, "running");
  assert.equal(controller.needsResume(), false);
  ctx.state = "interrupted";
  ctx.onstatechange();
  assert.deepEqual(calls, ["suspend", "resume", "resume"]);
});

test("切后台先淡出全部声部，25ms 后挂起；快速返回前台可取消挂起", t => {
  const { engine, controller, ctx, calls } = backgroundFixture(t);
  const fades = [];
  for (const midi of [60, 64]) {
    engine.activeVoices.add({
      midi, startAt: 0, endAt: 3, retireAt: Infinity, damping: [],
      damperGain: { gain: {
        cancelAndHoldAtTime() {}, setValueAtTime() {},
        linearRampToValueAtTime(value, at) { fades.push([midi, value, at]); },
      } },
      nodes: [{ stop(at) { assert.equal(at, 1.015); } }],
    });
  }
  controller.suspendForBackground();
  assert.deepEqual(fades, [[60, 0, 1.015], [64, 0, 1.015]]);
  t.mock.timers.tick(24);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, ["suspend"]);
  assert.equal(engine.suspendTimer, null);
  controller.resumeFromBackground();
  controller.suspendForBackground();
  assert.notEqual(engine.suspendTimer, null);
  t.mock.timers.tick(10);
  controller.resumeFromBackground();
  assert.equal(engine.suspendTimer, null);
  t.mock.timers.tick(50);
  assert.equal(ctx.state, "running");
  assert.deepEqual(calls, ["suspend", "resume"]);
});

test("切后台取消时钟探测，即使音频仍在运行也不重新注册", t => {
  const { engine, ctx, timers, calls } = clockFixture(t);
  const clear = t.mock.method(globalThis, "clearTimeout", () => {});
  engine.watchClock();
  const timer = engine.clockTimer;
  engine.suspendForBackground();
  assert.ok(clear.mock.calls.some(call => call.arguments[0] === timer));
  assert.equal(engine.clockTimer, null);
  ctx.state = "running";
  engine.watchClock();
  assert.equal(timers.mock.callCount(), 1);
  assert.deepEqual(calls, ["suspend"]);
});

test("假死时钟恢复等待 suspend 时切入后台，不再 resume", async t => {
  const { engine, ctx, calls } = clockFixture(t);
  const recovery = engine.recoverClock(ctx);
  engine.suspendForBackground();
  await recovery;
  assert.deepEqual(calls, ["suspend"]);
  assert.equal(engine.clockRecovering, false);
  assert.equal(ctx.state, "suspended");
});

test("没有上下文时切换前后台不创建音频，离线与已关闭上下文不挂起", () => {
  const engine = new PianoAudioEngine();
  engine.suspendForBackground();
  assert.equal(engine.ensureRunning(), null);
  engine.resumeFromBackground();
  assert.equal(engine.needsResume(), true);
  for (const context of [{ state: "closed" }, { state: "running", startRendering() {} }]) {
    new PianoAudioEngine({ context }).suspendForBackground();
  }
});

test("非有限值不进入主增益、声部或踏板计划", () => {
  const engine = new PianoAudioEngine();
  const writes = [];
  engine.ctx = { currentTime: 2 };
  engine.masterGain = {
    gain: { setTargetAtTime: (...args) => writes.push(args) },
  };

  engine.setVolume(0.73);
  for (const value of [NaN, Infinity, -Infinity, "broken"]) engine.setVolume(value);
  assert.equal(engine.volume, 0.73);
  assert.deepEqual(writes, [[0.73, 2, 0.015]]);
  assert.equal(engine.lastInvalidParam, "volume");

  engine.noteOn(60, NaN);
  engine.noteOn(60, 0.8, Infinity);
  assert.equal(engine.activeVoices.size, 0);
  assert.equal(engine.lastInvalidParam, "noteOn");

  engine.setPedalDepth(0.4);
  engine.setPedalDepth(NaN);
  engine.replacePlaybackPedalPlan(0.9, [{ at: 3, depth: NaN }]);
  assert.equal(engine.pedalDepth, 0.4);
  assert.deepEqual(engine.pedalChanges, []);
});

function touchFixture() {
  const listeners = new Map();
  const released = [];
  const pedalReleased = [];
  const target = {
    addEventListener(type, handler) { listeners.set(type, handler); },
  };
  const reset = bindInstrumentRelease(target, {
    releasePointer(id) { released.push(id); },
    getActiveInputCounts() { return {}; },
  }, {
    releasePedalPointer(id) { pedalReleased.push(id); },
  });
  return {
    released, pedalReleased, reset,
    down(id, origin) {
      listeners.get("pointerdown")({
        pointerType: "touch", pointerId: id, target: origin,
      });
    },
    send(type, fields) { listeners.get(type)({ type, ...fields }); },
  };
}

test("局部 touchcancel 仅释放已取消的琴键或踏板指针", () => {
  const f = touchFixture();
  const key = { closest: () => true };
  const pedal = { closest: () => true };
  f.down(81, key);
  f.down(96, pedal);
  f.send("touchcancel", {
    changedTouches: [{ identifier: 3, target: key }],
    touches: [{ identifier: 4, target: pedal }],
  });
  assert.deepEqual(f.released, [81]);
  assert.deepEqual(f.pedalReleased, [81]);
  f.send("pointerup", { pointerId: 96 });
  assert.deepEqual(f.released, [81, 96]);
});

test("同一元素上的双指不被误清，pointercancel 使用准确的 pointerId", () => {
  const f = touchFixture();
  const key = { closest: () => true };
  f.down(70, key);
  f.down(71, key);
  f.send("touchcancel", {
    changedTouches: [{ identifier: 1, target: key }],
    touches: [{ identifier: 2, target: key }],
  });
  assert.deepEqual(f.released, []);
  f.send("pointercancel", { pointerId: 70 });
  assert.deepEqual(f.released, [70]);
  f.send("touchend", { changedTouches: [{ target: key }], touches: [] });
  assert.deepEqual(f.released, [70, 71]);
});

test("last touch ending clears unmatched key and pedal origins once", () => {
  for (const type of ["touchend", "touchcancel"]) {
    const f = touchFixture();
    f.down(70, { closest: () => true });
    f.down(71, { closest: () => true });
    f.send(type, { changedTouches: [{ target: {} }], touches: [] });
    f.send(type, { changedTouches: [], touches: [] });
    assert.deepEqual(f.released, [70, 71]);
    assert.deepEqual(f.pedalReleased, [70, 71]);
  }
});

test("失焦清理后的迟到 touchcancel 不会再释放旧指针", () => {
  const f = touchFixture();
  const key = { closest: () => true };
  f.down(10, key);
  f.reset();
  f.send("touchcancel", { changedTouches: [{ target: key }], touches: [] });
  assert.deepEqual(f.released, []);
});

test("切曲后迟到的旧下载不会替换新曲或停止新播放", async t => {
  // 一个 note-on 和一个轨道结束事件的最小 Format 0 SMF。
  const bytes = Uint8Array.from([
    77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    77, 84, 114, 107, 0, 0, 0, 8, 0, 144, 60, 100, 0, 255, 47, 0,
  ]);
  const response = { ok: true, arrayBuffer: async () => bytes.buffer };
  const requests = [];
  t.mock.method(globalThis, "fetch", () =>
    new Promise(resolve => requests.push(resolve)));

  // 单测只驱动真实 playDemo / stopPlayback，避开浏览器 MIDI 和键盘绑定。
  const loaded = [];
  const bridge = Object.assign(Object.create(MidiBridge.prototype), {
    controller: { ensureRunning() {} },
    transport: { state: "stopped" },
    _playEpoch: 0,
    _playback: null,
    _demoCache: new Map(),
    _emit() {},
    _loadPlayback(parsed, source, key) {
      loaded.push({ key, events: parsed.events.length });
      this._playback = { source, key };
      return true;
    },
  });

  const first = bridge.playDemo("ravel_pavane");
  const second = bridge.playDemo("ravel_ondine");
  requests[1](response);
  await second;
  requests[0](response);
  await first;
  assert.deepEqual(loaded, [{ key: "ravel_ondine", events: 1 }]);
  assert.equal(bridge._playback.key, "ravel_ondine");
});
