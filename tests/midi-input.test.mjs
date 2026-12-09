import assert from "node:assert/strict";
import { test } from "node:test";
import { MidiBridge, KEYBOARD_BINDINGS } from "../web/js/midi-bridge.js";
import { MidiInput } from "../web/js/core/midi-input.js";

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
