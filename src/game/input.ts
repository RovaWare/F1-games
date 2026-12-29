import type { PlayerInput } from "./sim";

export interface InputActions {
  onCamera: () => void;
  onReset: () => void;
  onPause: () => void;
}

/** Keyboard + touch buttons + gamepad merged into one analogue PlayerInput. */
export class InputManager {
  readonly state: PlayerInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  touch = { throttle: false, brake: false, left: false, right: false, handbrake: false };
  private keys = new Set<string>();
  private padButtons = [false, false, false];
  private actions: InputActions;

  constructor(actions: InputActions) {
    this.actions = actions;
    window.addEventListener("keydown", this.down);
    window.addEventListener("keyup", this.up);
    window.addEventListener("blur", this.clear);
  }

  private down = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    if (k === "c") this.actions.onCamera();
    else if (k === "r") this.actions.onReset();
    else if (k === "escape" || k === "p") this.actions.onPause();
  };
  private up = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); };
  private clear = () => {
    this.keys.clear();
    this.touch.throttle = this.touch.brake = this.touch.left = this.touch.right = this.touch.handbrake = false;
  };

  poll(): PlayerInput {
    const k = this.keys;
    const t = this.touch;
    let throttle = k.has("w") || k.has("arrowup") || t.throttle ? 1 : 0;
    let brake = k.has("s") || k.has("arrowdown") || t.brake ? 1 : 0;
    // positive steer = left
    let steer = (k.has("a") || k.has("arrowleft") || t.left ? 1 : 0) - (k.has("d") || k.has("arrowright") || t.right ? 1 : 0);
    let handbrake = k.has(" ") || t.handbrake;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = p.axes[0] ?? 0;
      if (Math.abs(ax) > 0.12) steer = -Math.sign(ax) * Math.pow(Math.abs(ax), 1.6);
      throttle = Math.max(throttle, p.buttons[7]?.value ?? 0, p.buttons[0]?.pressed ? 1 : 0);
      brake = Math.max(brake, p.buttons[6]?.value ?? 0, p.buttons[2]?.pressed ? 1 : 0);
      handbrake = handbrake || !!p.buttons[1]?.pressed;
      const edge = [!!p.buttons[3]?.pressed, !!p.buttons[9]?.pressed, !!p.buttons[8]?.pressed];
      if (edge[0] && !this.padButtons[0]) this.actions.onCamera();
      if (edge[1] && !this.padButtons[1]) this.actions.onPause();
      if (edge[2] && !this.padButtons[2]) this.actions.onReset();
      this.padButtons = edge;
      break;
    }
    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = steer;
    this.state.handbrake = handbrake;
    return this.state;
  }

  dispose() {
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up);
    window.removeEventListener("blur", this.clear);
  }
}
