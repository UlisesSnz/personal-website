import { useCallback, useEffect, useEffectEvent, useReducer } from "react";
import {
  getCanaryBlinkDelay,
  getCanaryTransitionDeadline,
  initialCanaryMotion,
  isCanaryReturning,
  reduceCanaryMotion,
} from "@/lib/canary/canaryMotion";

const gestureTimeout = 2000;
const sleepFlowerDelay = 2500;
export const canaryActions = ["idle", "blink", "curious", "sleep", "hop", "happy", "glitch"];

export default function useCanaryMotion({ mode, panelOpen, reducedMotion, visible }) {
  const [motion, dispatch] = useReducer(reduceCanaryMotion, initialCanaryMotion);
  const { activity, gesture, approachDeadline, returning } = motion;
  const sleeping = activity.phase === "sleeping";
  const waking = activity.phase === "waking";
  const darkSleep = sleeping && mode === "dark";
  const panelReturning = isCanaryReturning(motion, { panelOpen });

  const onTimeElapsed = useEffectEvent((scheduledActivity) => {
    dispatch({
      type: "timeElapsed",
      activity: scheduledActivity,
      view: { mode, panelOpen, reducedMotion, visible },
      now: Date.now(),
      playAgain: motion.activity.phase === "waking" && Math.random() < 0.5,
      random: Math.random(),
    });
  });

  useEffect(() => {
    const deadline = getCanaryTransitionDeadline(
      { activity, approachDeadline, returning }, { mode, panelOpen, reducedMotion, visible }, Date.now(),
    );
    if (deadline === null) return;

    let timeout;
    function waitForDeadline() {
      const remaining = deadline - Date.now();
      if (remaining > 0) timeout = window.setTimeout(waitForDeadline, remaining);
      else onTimeElapsed(activity);
    }

    timeout = window.setTimeout(waitForDeadline, Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [activity, approachDeadline, mode, panelOpen, reducedMotion, returning, visible]);

  useEffect(() => {
    if (!darkSleep || activity.flowerVisible) return;
    const timeout = window.setTimeout(() => dispatch({ type: "sleepLampReady", activity }), sleepFlowerDelay);
    return () => window.clearTimeout(timeout);
  }, [activity, darkSleep]);

  useEffect(() => {
    if (!visible || reducedMotion || activity.phase !== "idle" || gesture || panelReturning) return;
    const timeout = window.setTimeout(() => dispatch({ type: "blink", activity }), getCanaryBlinkDelay(Math.random()));
    return () => window.clearTimeout(timeout);
  }, [activity, gesture, panelReturning, reducedMotion, visible]);

  const endGesture = useCallback((gesture) => dispatch({ type: "gestureFinished", gesture }), []);
  useEffect(() => {
    if (!gesture || panelReturning) return;
    const timeout = window.setTimeout(() => endGesture(gesture), gestureTimeout);
    return () => window.clearTimeout(timeout);
  }, [endGesture, gesture, panelReturning]);

  function input(type) {
    dispatch({ type, now: Date.now(), random: Math.random(), view: { panelOpen, reducedMotion } });
  }

  const rememberSleepPosition = useCallback((playDeadline, position) => {
    dispatch({ type: "sleepPositionCaptured", playDeadline, position });
  }, []);
  const setApproachingFlower = useCallback((approaching, deadline) => {
    dispatch({ type: approaching ? "approachStarted" : "approachFinished", deadline });
  }, []);
  const setReturningToCenter = useCallback((returning) => dispatch({ type: "returnChanged", returning }), []);

  const idleGesture = reducedMotion || activity.phase !== "idle" ? "idle" : gesture ?? "idle";
  const holdingSleepPose = sleeping || waking;
  return {
    action: holdingSleepPose ? "sleep" : idleGesture,
    waking,
    flowerPlayDeadline: activity.phase === "playing" && panelOpen ? activity.deadline : null,
    finishedPlayDeadline: holdingSleepPose ? activity.finishedPlayDeadline ?? null : null,
    sleepPosition: holdingSleepPose ? activity.sleepPosition ?? null : null,
    sleepingWithFlower: darkSleep && activity.flowerVisible === true,
    edit: () => input("editDraft"),
    interact: () => input("interact"),
    clickMascot: () => input("clickMascot"),
    endGesture,
    finishAutomaticWake: () => dispatch({
      type: "wakeFinished", view: { mode, panelOpen }, now: Date.now(),
      playAgain: Math.random() < 0.5, random: Math.random(),
    }),
    rememberSleepPosition,
    setApproachingFlower,
    setReturningToCenter,
  };
}
