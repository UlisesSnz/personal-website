import assert from "node:assert/strict";
import test from "node:test";
import { getCanaryBlinkDelay, getCanaryTransitionDeadline, initialCanaryMotion, reduceCanaryMotion } from "./canaryMotion.js";

const light = { mode: "light", panelOpen: true, reducedMotion: false, visible: true };
const dark = { ...light, mode: "dark" };
const playing = { ...initialCanaryMotion, activity: { phase: "playing", deadline: 6000 } };

function expire(state, now, { view = light, random = 0, playAgain = false } = {}) {
  return reduceCanaryMotion(state, { type: "timeElapsed", activity: state.activity, view, now, random, playAgain });
}

test("an approach that starts before the play timer is processed finishes before sleep", () => {
  const moving = reduceCanaryMotion(playing, { type: "approachStarted", deadline: 6000 });
  assert.equal(expire(moving, 6000), moving);
  assert.equal(expire(moving, 6001, { view: dark }), moving);

  const arrived = reduceCanaryMotion(moving, { type: "approachFinished", deadline: 6000 });
  assert.deepEqual(expire(arrived, 6100).activity, {
    phase: "sleeping", finishedPlayDeadline: 6000, deadline: 126100,
  });
});

test("an old arrival does not clear the approach for a newer game", () => {
  const nextGame = { ...playing, activity: { phase: "playing", deadline: 9000 }, approachDeadline: 9000 };
  assert.equal(reduceCanaryMotion(nextGame, { type: "approachFinished", deadline: 6000 }), nextGame);
});

test("writing cancels the previous deadline and protects the return until arrival", () => {
  const returning = reduceCanaryMotion(playing, { type: "returnChanged", returning: true });
  const editing = reduceCanaryMotion(returning, { type: "editDraft", now: 6000, random: 0, view: light });
  const stale = { type: "timeElapsed", activity: playing.activity, now: 6000, random: 0, view: light };
  assert.equal(reduceCanaryMotion(editing, stale), editing);
  assert.equal(editing.gesture, "curious");
  assert.equal(getCanaryTransitionDeadline(editing, light, 6100), null);
  const centered = reduceCanaryMotion(editing, { type: "returnChanged", returning: false });
  assert.equal(getCanaryTransitionDeadline(centered, light, 6100), 126000);
});

test("light sleep preserves the settled pose until an automatic wake finishes", () => {
  for (const [random, duration] of [[0, 120000], [1, 300000]]) {
    const asleep = expire(playing, 6000, { random });
    const saved = reduceCanaryMotion(asleep, {
      type: "sleepPositionCaptured", playDeadline: 6000, position: { position: 0.31, facing: -1 },
    });
    assert.equal(getCanaryTransitionDeadline(saved, light, 6000), 6000 + duration);
    assert.equal(getCanaryTransitionDeadline(saved, dark, 6000), null);
    const waking = expire(saved, saved.activity.deadline);
    assert.equal(waking.activity.phase, "waking");
    assert.deepEqual(waking.activity.sleepPosition, saved.activity.sleepPosition);
    assert.equal(getCanaryTransitionDeadline(waking, light, 310000), null);

    const wake = { type: "wakeFinished", view: light, now: 310000, random: 0 };
    assert.deepEqual(reduceCanaryMotion(waking, { ...wake, playAgain: true }).activity, { phase: "playing", deadline: 490000 });
    assert.deepEqual(reduceCanaryMotion(waking, wake).activity, { phase: "idle", deadline: 430000 });
  }
});

test("waking without a panel leaves Bug idle even if the next choice was play", () => {
  const waking = expire(expire(playing, 6000), 126000);
  const next = expire(waking, 126000, { view: { ...light, panelOpen: false }, playAgain: true });
  assert.equal(next.activity.phase, "idle");
});

test("manual interaction wins over automatic wake and three rapid clicks trigger Glitch", () => {
  const waking = expire(expire(playing, 6000), 126000);
  const click = { type: "clickMascot", now: 126100, view: light, random: 0 };
  const happy = reduceCanaryMotion(waking, click);
  assert.equal(happy.gesture, "happy");
  assert.equal(reduceCanaryMotion(happy, { type: "wakeFinished", view: light, now: 126200, playAgain: true, random: 0 }), happy);
  const second = reduceCanaryMotion(happy, { ...click, now: 126300 });
  const third = reduceCanaryMotion(second, { ...click, now: 126500 });
  assert.equal(third.gesture, "glitch");
  const later = reduceCanaryMotion(third, { ...click, now: 127300 });
  assert.equal(later.gesture, "happy");
});

test("ambient blink delay stays between five and eleven seconds", () => {
  assert.equal(getCanaryBlinkDelay(0), 5000);
  assert.equal(getCanaryBlinkDelay(1), 11000);
});
