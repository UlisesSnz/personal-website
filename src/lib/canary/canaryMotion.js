const minute = 60_000;
const typingPause = 1000;
const clickBurstGap = 650;
const clicksForGlitch = 3;

export const initialCanaryMotion = {
  activity: { phase: "idle", deadline: null },
  gesture: null,
  approachDeadline: null,
  returning: false,
  lastEdit: -Infinity,
  clickBurst: null,
};

export const getCanaryBlinkDelay = (random) => 5000 + Math.round(random * 6000);

function startActivity(phase, { now, random }, earliest = 2) {
  return { phase, deadline: now + Math.round((earliest + random * (5 - earliest)) * minute) };
}

function canPlay({ mode, panelOpen }) {
  return mode === "light" && panelOpen;
}

export function isCanaryReturning({ activity, returning }, { panelOpen }) {
  return panelOpen && (returning || activity.phase === "waking");
}

export function getCanaryTransitionDeadline(state, { mode, panelOpen, reducedMotion, visible }, now) {
  const { activity, approachDeadline } = state;
  if (activity.phase === "playing") {
    if (panelOpen && !reducedMotion && approachDeadline === activity.deadline) return null;
    return mode === "dark" ? now : activity.deadline;
  }
  if (activity.phase === "sleeping") return mode === "light" ? activity.deadline : null;
  if (activity.phase === "waking") return !panelOpen || reducedMotion ? now : null;
  if (!visible || isCanaryReturning(state, { panelOpen }) || (mode !== "dark" && !canPlay({ mode, panelOpen }))) {
    return null;
  }
  return activity.deadline ?? now;
}

function afterWake(event) {
  return canPlay(event.view) && event.playAgain
    ? startActivity("playing", event, 3)
    : startActivity("idle", event);
}

function advanceActivity(state, event) {
  const { activity } = state;
  const deadline = getCanaryTransitionDeadline(state, event.view, event.now);
  if (activity !== event.activity || deadline === null || deadline > event.now) return state;

  switch (activity.phase) {
    case "playing":
      return {
        ...state,
        approachDeadline: null,
        activity: { ...startActivity("sleeping", event), finishedPlayDeadline: activity.deadline },
      };
    case "sleeping":
      return { ...state, activity: { ...activity, phase: "waking" } };
    case "waking":
      return { ...state, activity: afterWake(event) };
    case "idle": {
      if (activity.deadline === null) return { ...state, activity: startActivity("idle", event) };
      const next = event.view.mode === "dark"
        ? startActivity("sleeping", event)
        : startActivity("playing", event, 3);
      return { ...state, activity: next };
    }
    default:
      return state;
  }
}

function clickMascot(state, event) {
  const reset = { ...state, activity: startActivity("idle", event), lastEdit: -Infinity };
  if (event.view.reducedMotion) return reset;

  const previous = state.clickBurst;
  const count = previous && event.now - previous.at <= clickBurstGap ? previous.count + 1 : 1;
  const clickBurst = { at: event.now, count };
  const gesture = count < clicksForGlitch ? "happy" : count === clicksForGlitch ? "glitch" : state.gesture;
  return { ...reset, gesture, clickBurst };
}

function editDraft(state, event) {
  const { phase } = state.activity;
  const { panelOpen, reducedMotion } = event.view;
  const asleep = phase === "sleeping" || phase === "waking";
  let gesture = state.gesture;
  if (!reducedMotion) {
    if (asleep && !panelOpen) gesture = "hop";
    else if (gesture !== "hop" && (asleep || (phase === "playing" && panelOpen) || event.now - state.lastEdit >= typingPause)) {
      gesture = "curious";
    }
  }

  return { ...state, activity: startActivity("idle", event), lastEdit: event.now, clickBurst: null, gesture };
}

export function reduceCanaryMotion(state, event) {
  const { activity } = state;
  switch (event.type) {
    case "timeElapsed":
      return advanceActivity(state, event);
    case "interact":
      return activity.phase === "idle" ? { ...state, activity: startActivity("idle", event) } : state;
    case "editDraft":
      return editDraft(state, event);
    case "clickMascot":
      return clickMascot(state, event);
    case "approachStarted":
      return activity.phase === "playing" && activity.deadline === event.deadline
        ? { ...state, approachDeadline: event.deadline }
        : state;
    case "approachFinished":
      return state.approachDeadline === event.deadline ? { ...state, approachDeadline: null } : state;
    case "returnChanged":
      return state.returning === event.returning ? state : { ...state, returning: event.returning };
    case "wakeFinished":
      return activity.phase === "waking" ? { ...state, activity: afterWake(event) } : state;
    case "sleepPositionCaptured":
      if (activity.phase !== "sleeping" || activity.finishedPlayDeadline !== event.playDeadline || activity.sleepPosition) return state;
      return { ...state, activity: { ...activity, sleepPosition: event.position } };
    case "sleepLampReady":
      return activity === event.activity && activity.phase === "sleeping"
        ? { ...state, activity: { ...activity, flowerVisible: true } }
        : state;
    case "blink":
      return activity === event.activity && activity.phase === "idle" && !state.gesture && !state.returning
        ? { ...state, gesture: "blink" }
        : state;
    case "gestureFinished":
      return state.gesture === event.gesture ? { ...state, gesture: event.gesture === "hop" ? "curious" : null } : state;
    default:
      return state;
  }
}
