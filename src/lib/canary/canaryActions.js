const actions = {
  idle: { folder: "01_IDLE", frames: 4, fps: 4, loop: true },
  blink: { folder: "02_BLINK", frames: 2, fps: 5 },
  hop: { folder: "03_HOP", frames: 4, fps: 7 },
  fly: { folder: "04_FLY", frames: 6, fps: 9, loop: true },
  sleep: { folder: "05_SLEEP", frames: 2, fps: 2, loop: true },
  curious: {
    folder: "06_CORIOUS",
    frames: 3,
    fps: 5,
    frameStyles: { 1: { transform: "scale(1.37)", transformOrigin: "50% 100%" } },
  },
  talk: { folder: "07_TALK", frames: 4, fps: 6, loop: true },
  alert: { folder: "08_ALERT", frames: 3, fps: 6 },
  glitch: { folder: "09_GLITCH", frames: 3, fps: 8 },
  happy: { folder: "10_HAPPY", frames: 3, fps: 6 },
};

export const CANARY_ACTION_NAMES = Object.keys(actions);
export const DEFAULT_CANARY_SIZE = 36;
export const CANARY_WAKE_HOP_DURATION = 620;

export const normalizeCanaryAction = (action) => Object.hasOwn(actions, action) ? action : "idle";

export const getCanaryActionConfig = (action) => actions[normalizeCanaryAction(action)];

export function getCanaryFrameSrc(action, frameIndex) {
  const { folder } = getCanaryActionConfig(action);
  const frameNumber = String(frameIndex + 1).padStart(2, "0");
  return `/canary/${folder}/${frameNumber}.png`;
}

export function getCanaryActionDuration(action) {
  const { frames, fps } = getCanaryActionConfig(action);
  return Math.ceil((frames / fps) * 1000);
}
