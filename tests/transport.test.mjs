import { PianoController } from "../web/js/core/piano-controller.js";
import { PianoAudioEngine } from "../web/js/core/audio-engine.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Transport } from "../web/js/core/transport.js";

function harness() {
  let now = 0, next = 1;
  const intervals = new Map(), frames = new Map(), audio = [], visual = [], cancelled = [], state = [];
  const transport = new Transport({
    now: () => now,
    scheduleAudio: (ev, at, source) => audio.push([ev.type, ev.midi, at, source]),
    emitVisual: (ev, at, source) => visual.push([ev.type, ev.midi, at, source]),
    cancelPlayback: source => cancelled.push(source),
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
  return {transport,advance,audio,visual,cancelled,state,frames,intervals};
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

test("natural end flushes last visual before cancelling and stops replay cleanly",()=>{
 const {transport,advance,audio,visual,cancelled,intervals}=harness();
 transport.load({durationMs:0,events:[{ms:0,type:"noteon",midi:60}]},"file");
 transport.play();
 advance(.08,{frame:false});
 assert.equal(intervals.size,1);
 assert.equal(cancelled.length,0);
 advance(.08,{tick:false});
 assert.equal(visual.length,1);
 advance(.10);
 assert.equal(intervals.size,0);
 assert.deepEqual(cancelled,["file"]);
 transport.play();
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
