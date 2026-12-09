import { MidiBridge, KEYBOARD_BINDINGS } from "../web/js/midi-bridge.js";
import { MidiInput } from "../web/js/core/midi-input.js";
import { PianoController } from "../web/js/core/piano-controller.js";
import { PianoAudioEngine } from "../web/js/core/audio-engine.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Transport } from "../web/js/core/transport.js";

function harness() {
  let now = 0, next = 1;
  const intervals = new Map(), frames = new Map(), audio = [], visual = [], cancelled = [], finished = [], state = [];
  const transport = new Transport({
    now: () => now,
    scheduleAudio: (ev, at, source) => audio.push([ev.type, ev.midi ?? ev.depth, at, source]),
    emitVisual: (ev, at, source) => visual.push([ev.type, ev.midi, at, source]),
    cancelPlayback: source => cancelled.push(source),
    finishPlayback: source => finished.push(source),
    emit: (type, value) => state.push([type, value]),
    setIntervalFn: (cb, ms) => { assert.equal(ms, 25); intervals.set(next, cb); return next++; },
    clearIntervalFn: id => intervals.delete(id),
    requestFrame: cb => { frames.set(next, cb); return next++; },
    cancelFrame: id => frames.delete(id),
  });
  function advance(seconds, { tick=true, frame=true }={}) {
    now = seconds;
    if (tick) for (const cb of [...intervals.values()]) cb();
    if (frame) for (const [id, cb] of [...frames]) { frames.delete(id); cb(); }
  }
  return {transport,advance,audio,visual,cancelled,finished,state,frames,intervals};
}

const music = {
  durationMs: 400,
  events: [{ms:0,type:"noteon",midi:60,velocity:.7}, {ms:90,type:"noteoff",midi:60},
    {ms:220,type:"noteon",midi:64,velocity:.7}, {ms:300,type:"noteoff",midi:64}],
};

test("schedules within the audio horizon and emits only due visuals", () => {
  const {transport,advance,audio,visual,state}=harness();
  transport.load(music,"demo");
  transport.play();
  assert.deepEqual(audio.map(x=>x[0]),["noteon","noteoff"]);
  assert.ok(audio[0][2] > 0 && audio[1][2] <= .12);
  assert.deepEqual(visual,[]);
  advance(.03);
  assert.deepEqual(visual.map(x=>x[0]),["noteon"]);
  advance(.12);
  assert.deepEqual(visual.map(x=>x[0]),["noteon","noteoff"]);
  assert.ok(state.some(x=>x[0]==="transport:progress"));
  assert.equal(audio.some(x=>x[1]===64),false);
  advance(.13);
  assert.ok(audio.some(x=>x[1]===64));
});

test("pause and seek cancel scheduled audio and do not emit stale visual notes",()=>{
 const {transport,advance,visual,audio,cancelled,frames}=harness();
 transport.load(music,"demo");transport.play();
 const stale=[...frames.values()][0];
 advance(.03);
 transport.pause();
 assert.equal(cancelled.at(-1),"demo");
 const n=visual.length;
 stale?.();
 advance(.09);
 assert.equal(visual.length,n);
 transport.seek(200);
 transport.resume();
 assert.equal(audio.at(-1)[1],64);
 assert.ok(audio.at(-1)[2]>.09);
});

test("load replaces source; tempo is clamped and active tempo changes cancel old schedule",()=>{
 const {transport,advance,cancelled,state,intervals}=harness();
 transport.load(music,"demo");transport.play();advance(.04);
 transport.load(music,"replay");transport.play();
 assert.ok(cancelled.includes("demo"));
 transport.setTempo(9);
 assert.equal(state.filter(x=>x[0]==="transport:state").at(-1)[1].tempo,1.5);
 assert.equal(cancelled.at(-1),"replay");
 transport.setTempo(.1);
 assert.equal(state.filter(x=>x[0]==="transport:state").at(-1)[1].tempo,.5);
 transport.load(music,"file");transport.play();
 transport.stop();
 assert.equal(cancelled.at(-1),"file");
 assert.equal(intervals.size,0);
});

test("natural end flushes last visual before finishing and does not hard-cancel",()=>{
 const {transport,advance,audio,visual,cancelled,finished,intervals}=harness();
 transport.load({durationMs:0,events:[{ms:0,type:"noteon",midi:60}]},"file");
 transport.play();
 advance(.08,{frame:false});
 assert.equal(intervals.size,1);
 assert.equal(cancelled.length,0);
 advance(.08,{tick:false});
 assert.equal(visual.length,1);
 advance(.10);
 assert.equal(intervals.size,0);
 advance(.20);
 assert.deepEqual(finished,["file"]);
 assert.deepEqual(cancelled,[]);
 transport.play();
 transport.pause();
 assert.deepEqual(finished,["file"]);
 assert.deepEqual(cancelled,["file"]);
 assert.equal(audio.length,2);
});

test("stale timer cannot append audio after pause or timeline replacement",()=>{
 const {transport,audio,intervals,advance}=harness();
 transport.load(music);transport.play();
 const stale=[...intervals.values()][0];
 transport.pause();
 const before=audio.length;
 advance(.5);
 stale();
 assert.equal(audio.length,before);
});

test("playback audio and visuals cancel without releasing live owners or the lock", () => {
 const calls=[], callbacks=[];
 const audio={
  ctx:{currentTime:0},
  watchClock(){},
  noteOn:(...args)=>calls.push(["on",...args]),
  noteOff:(...args)=>calls.push(["off",...args]),
  setPedalDepth:(...args)=>calls.push(["livePedal",...args]),
  cancelPlaybackSource:(...args)=>calls.push(["cancel",...args]),
  replacePlaybackPedalPlan:(...args)=>calls.push(["plan",...args]),
 };
 const controller=new PianoController(audio, cb=>callbacks.push(cb),()=>{});
 controller.press(60,.6,"touch:1");
 controller.setPedal(1,"ui-lock");
 controller.schedulePlayback({type:"noteon",midi:60,velocity:.8},.05,"file");
 controller.schedulePlayback({type:"noteon",midi:64,velocity:.7},.06,"file");
 controller.schedulePlayback({type:"pedal",depth:.45},.065,"file");
 controller.schedulePlayback({type:"noteoff",midi:64},.08,"file");
 assert.deepEqual(calls.filter(c=>c[0]==="on"),[["on",60,.6],["on",64,.7,.06,"transport:file"]]);
 assert.deepEqual(calls.find(c=>c[0]==="off"),["off",64,.08,"transport:file"]);
 assert.deepEqual(calls.find(c=>c[0]==="plan"),["plan",1,[{at:.065,depth:1}]]);
 assert.equal(controller.notes.has(64),false);
 controller.displayPlayback({type:"noteon",midi:64,velocity:.7},.06,"file");
 controller.displayPlayback({type:"pedal",depth:.45},.065,"file");
 assert.ok(controller.notes.get(64).has("demo"));
 controller.cancelPlayback("file");
 assert.equal(controller.notes.has(64),false);
 assert.ok(controller.notes.get(60).has("touch:1"));
 assert.equal(controller.pedalLocked,true);
 assert.deepEqual(calls.slice(-2),[["cancel","transport:file"],["plan",1,[]]]);
});

test("engine releases and cancels only the selected playback voices", () => {
 const audio=new PianoAudioEngine({context:{currentTime:.05}});
 const live={midi:90,source:null,startAt:0,keyUpAt:Infinity,endAt:2,retireAt:Infinity};
 const scheduled={midi:90,source:"transport:demo",startAt:.08,keyUpAt:Infinity,endAt:2,retireAt:Infinity};
 const other={...scheduled,source:"transport:other"};
 audio.activeVoices=new Set([live,scheduled,other]);
 audio.noteOff(90,.15,"transport:demo");
 assert.equal(live.keyUpAt,Infinity);
 assert.equal(scheduled.keyUpAt,.15);
 const fades=[];
 audio._fadeVoice=(voice,when,fade)=>fades.push([voice,when,fade]);
 audio.cancelPlaybackSource("transport:demo");
 assert.equal(fades.length,1);
 assert.equal(fades[0][0],scheduled);
 assert.equal(fades[0][1],.05);
 assert.ok(fades[0][2]>=.015);
});

function rig(t) {
  const saved = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = saved; });
  const calls = [];
  const controller = {};
  for (const fn of ["press", "release", "setPedal", "releaseSource"]) controller[fn] = (...a) => calls.push([fn, ...a]);
  const bridge = new MidiBridge(controller);
  const event = (type,code,fields={}) => {
    const e = Object.assign(new Event(type,{cancelable:true}),{code,...fields});
    window.dispatchEvent(e);
    return e;
  };
  return {bridge,calls,event};
}

test("old MIDI bridge still exposes the split live-input API", t => {
  const {bridge} = rig(t);
  assert.ok(bridge instanceof MidiInput);
  assert.ok(KEYBOARD_BINDINGS.length>0);
  assert.equal(typeof bridge.playDemo,"function");
});

test("Space prevents default on repeated press and release without damaging editable input", t => {
  const {calls,event} = rig(t);
  assert.equal(event("keydown","Space").defaultPrevented,true);
  assert.equal(event("keydown","Space",{repeat:true}).defaultPrevented,true);
  assert.equal(event("keyup","Space").defaultPrevented,true);
  const input = {tagName:"INPUT"};
  const e = new Event("keydown",{cancelable:true});
  Object.defineProperties(e,{code:{value:"Space"},target:{value:input}});
  window.dispatchEvent(e);
  assert.equal(e.defaultPrevented,false);
  assert.deepEqual(calls,[["setPedal",1,"kbd:Space"],["setPedal",0,"kbd:Space"]]);
});

test("releasing Command clears only keyboard ownership", t => {
 const {bridge,calls,event}=rig(t);
 event("keydown","KeyQ");
 event("keydown","KeyW");
 event("keydown","Space");
 const snapshot=[...bridge.pressedKeyCodes];
 event("keyup","MetaLeft",{key:"Meta",metaKey:true});
 assert.equal(bridge.pressedKeyCodes.size,0);
 for(const [code,midi] of snapshot) assert.ok(calls.some(a=>a[0]==="release"&&a[1]===midi&&a[2]==="kbd:"+code));
 assert.ok(calls.some(a=>a[0]==="setPedal"&&a[1]===0&&a[2]==="kbd:Space"));
 assert.ok(calls.every(a=>a.at(-1).startsWith("kbd:")));
});

test("hardware CC64 still reports fractional depth", t => {
  const {bridge,calls}=rig(t);
  bridge._handleMidiMessage({data:Uint8Array.of(0xb0,64,45)},"midi:hardware");
  assert.deepEqual(calls,[["setPedal",45/127,"midi:hardware"]]);
});

test("disconnecting one Web MIDI port releases only that port", async t => {
  const {bridge,calls}=rig(t);
  const saved=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  const first={id:"first",name:"First",type:"input",state:"connected"};
  const second={id:"second",name:"Second",type:"input",state:"connected"};
  const access={inputs:new Map([[first.id,first],[second.id,second]])};
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{requestMIDIAccess:async()=>access}});
  t.after(()=>{if(saved)Object.defineProperty(globalThis,"navigator",saved);else delete globalThis.navigator;});
  assert.equal(await bridge.initWebMidi(),true);
  first.state="disconnected";
  access.onstatechange({port:first});
  assert.deepEqual(calls,[["releaseSource","midi:first"]]);
  assert.deepEqual(bridge.connectedDevices,["Second"]);
});


test("seek, tempo change and resume restore the current fractional pedal first", () => {
  const {transport:t, advance, audio, visual} = harness();
  t.load({events:[
    {type:"pedal",ms:0,depth:.65}, {type:"noteon",ms:220,midi:60},
    {type:"pedal",ms:400,depth:.25}, {type:"noteon",ms:600,midi:64},
    {type:"pedal",ms:900,depth:0}, {type:"noteoff",ms:1100,midi:64},
  ]}, "file");
  const scheduled = () => audio.map(e => e.slice(0,2));
  t.play();
  audio.length = 0;
  t.seek(200);
  assert.deepEqual(scheduled(), [["pedal",.65], ["noteon",60]]);
  assert.ok(audio[0][2] < audio[1][2]);
  advance(.31);
  assert.deepEqual(visual[0].slice(0,1),["pedal"]);
  audio.length = 0;
  t.setTempo(1.5);
  assert.deepEqual(scheduled(), [["pedal",.25], ["noteon",64]]);
  t.pause(); // still before the new lead has elapsed
  assert.ok(t.snapshot().positionMs > 480);
  audio.length = 0;
  t.resume();
  assert.deepEqual(scheduled(), [["pedal",.25], ["noteon",64]]);
  audio.length = 0;
  t.seek(900);
  assert.deepEqual(scheduled(), [["pedal",0]]);
});

test("natural audio finish releases unmatched playback notes only, with no forced fade", () => {
  const engine = new PianoAudioEngine({context:{currentTime:.4}});
  const voice = {midi:60,source:"transport:file",startAt:.05,endAt:2,retireAt:Infinity,keyUpAt:Infinity};
  const ended = {...voice,keyUpAt:.2};
  const live = {...voice,source:null};
  const reserved = {...voice,startAt:.6};
  engine.activeVoices = new Set([ended,voice,live,reserved]);
  const dampers = [];
  engine._scheduleDamper = (...args) => dampers.push(args);
  engine._fadeVoice = () => assert.fail("natural end truncated a tail");
  engine.finishPlaybackSource("transport:file");
  assert.deepEqual(dampers, [[voice,.4]]);
  assert.equal(ended.keyUpAt,.2);
  assert.equal(live.keyUpAt,Infinity);
  assert.equal(reserved.keyUpAt,Infinity);
});

test("controller natural finish restores live pedal lock without hard-cancelling playback", () => {
  const calls=[];
  const audio={ctx:{currentTime:0},watchClock(){},noteOn(){},
    setPedalDepth(){},replacePlaybackPedalPlan:(...a)=>calls.push(["plan",...a]),
    cancelPlaybackSource:()=>assert.fail("natural end must not cancel"),
    finishPlaybackSource:(...a)=>calls.push(["finish",...a])};
  const c=new PianoController(audio,()=>{},()=>{});
  c.press(60,.7,"touch:1");
  c.setPedal(1,"ui-lock");
  c.schedulePlayback({type:"pedal",depth:.55},.05,"file");
  c.displayPlayback({type:"noteon",midi:64,velocity:.6},.06,"file");
  c.displayPlayback({type:"pedal",depth:.55},.05,"file");
  audio.ctx.currentTime=.1;
  c.finishPlayback("file");
  assert.equal(c.notes.has(64),false);
  assert.equal(c.notes.get(60).has("touch:1"),true);
  assert.equal(c.pedalLocked,true);
  assert.deepEqual(calls.slice(-2), [["plan",1,[]],["finish","transport:file"]]);
});
