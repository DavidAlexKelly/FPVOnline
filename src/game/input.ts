/** The pilot's controls: radio or gamepad, keyboard and touch, merged. */
import { gamepadInput, keyboardInput, mergeInputs, touchInput, type GamepadInputSource } from "@fpvdronejs/core/input";
import type { InputSource } from "@fpvdronejs/core";
import type { Settings } from "../app/store";

export interface PilotInput {
  source: InputSource;
  gamepad: GamepadInputSource;
  touch: boolean;
  dispose(): void;
}

let sharedGamepad: GamepadInputSource | null = null;

/** One gamepad reader for the whole app, so its calibration is shared between screens. */
export function getGamepad(): GamepadInputSource {
  sharedGamepad ??= gamepadInput();
  return sharedGamepad;
}

export function createPilotInput(settings: Settings, container: HTMLElement): PilotInput {
  const gamepad = getGamepad();
  const sources: InputSource[] = [gamepad];
  // Keyboard: arm with Space, R resets, X (hold) for turtle mode.
  const keyboard = settings.keyboard ? keyboardInput({ switches: { turtle: "KeyX" } }) : null;
  if (keyboard) sources.push(keyboard);
  const wantTouch =
    settings.touch === "on" ||
    (settings.touch === "auto" && typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  const touch = wantTouch ? touchInput({ container }) : null;
  if (touch) sources.push(touch);
  return {
    source: mergeInputs(...sources),
    gamepad,
    touch: !!touch,
    dispose() {
      keyboard?.dispose?.();
      touch?.dispose?.();
    },
  };
}
