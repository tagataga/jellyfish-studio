import { PianoAudioEngine } from "./core/audio-engine.js";
import { PianoController } from "./core/piano-controller.js";
import { MidiBridge } from "./midi-bridge.js";

/** Construct the player below the UI boundary; views only receive public controls. */
export function createPlayer(scheduleFrame) {
  const controller = new PianoController(new PianoAudioEngine(), scheduleFrame, () => midi.pausePlayback());
  const midi = new MidiBridge(controller);
  return { controller, midi };
}
