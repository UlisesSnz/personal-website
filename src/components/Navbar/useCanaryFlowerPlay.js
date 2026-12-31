import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { CANARY_WAKE_HOP_DURATION, getCanaryActionDuration } from "@/lib/canary/canaryActions";
import {
  FLOWER_LIFETIME,
  createCanaryFlowerSearch,
  getCanaryTravel,
  getFlowerTravel,
  pickNextFlowerPosition,
} from "@/lib/canary/canaryFlowerSearch";

const flowerLoadTimeout = 6000;
const approachEventGrace = 200;
const landingDuration = 180;
export const flowerFadeDuration = 260;
const restPose = { action: "idle", facing: -1, position: 0.5, travel: null, flower: null };
const quietFlower = { position: 0.24, seed: 0 };

function readPosition(button, width, fallback) {
  const left = Number.parseFloat(window.getComputedStyle(button).left);
  return width && Number.isFinite(left) ? left / width : fallback;
}

export default function useCanaryFlowerPlay({
  deadline,
  finishedPlayDeadline,
  sleepPosition,
  reducedMotion,
  stage,
  canarySize,
  flowerSize,
  onApproachChange,
  onAutomaticWakeEnd,
  onReturnChange,
  onSleepPosition,
}) {
  const [scene, setScene] = useState(null);
  const [settledScene, setSettledScene] = useState(null);
  const [returnTrip, setReturnTrip] = useState(null);
  // Typing resets the parent activity, but an approach in progress keeps its play deadline until arrival.
  const finishingApproach = !reducedMotion && returnTrip?.playDeadline != null;
  const playDeadline = finishingApproach ? returnTrip.playDeadline : deadline;
  const activeReturn = finishingApproach ? null : returnTrip;
  const blooming = useRef(null);
  const arrival = useRef(null);
  const flowerSeed = useRef(0);
  const finalPlayPose = finishedPlayDeadline !== null && scene?.deadline === finishedPlayDeadline ? scene : null;
  const settlingPose = settledScene?.deadline === finishedPlayDeadline ? settledScene : null;

  const onFlowerReady = useCallback((seed) => {
    if (blooming.current?.seed === seed) blooming.current.finish(true);
  }, []);

  const onApproachMotionEnd = useCallback((event) => {
    const approach = arrival.current;
    if (!approach || event.target !== event.currentTarget) return;

    if (event.type === "transitionend" && event.propertyName === "left") approach.positionFinished = true;
    if (event.type === "animationend") approach.animationFinished = true;
    if (approach.positionFinished && approach.animationFinished) approach.finish(true);
  }, []);

  const startQueuedReturn = useEffectEvent(() => {
    if (!finishingApproach) return false;
    setReturnTrip({ ...returnTrip, playDeadline: null });
    return true;
  });

  const finishAutomaticWake = useEffectEvent(() => onAutomaticWakeEnd());

  useEffect(() => {
    if (!activeReturn && (playDeadline === null || reducedMotion)) return;

    let stopped = false;
    let approaching = false;
    let finishWait;
    let fadeTimer;
    let pose = activeReturn?.pose ?? restPose;
    let lastFlower = null;

    function wait(delay, { seed, forApproach = false } = {}) {
      return new Promise((resolve) => {
        const timer = window.setTimeout(() => finish(seed === undefined), delay);
        function finish(completed) {
          window.clearTimeout(timer);
          finishWait = null;
          if (blooming.current?.finish === finish) blooming.current = null;
          if (arrival.current?.finish === finish) arrival.current = null;
          resolve(completed);
        }

        finishWait = finish;
        if (seed !== undefined) blooming.current = { seed, finish };
        if (forApproach) arrival.current = { finish, positionFinished: false, animationFinished: false };
      });
    }

    function show(changes) {
      pose = { ...pose, ...changes };
      setScene({ ...pose, deadline: playDeadline, returnTrip: activeReturn });
    }

    function travelTo(travel, changes) {
      const arrived = wait(travel.duration + approachEventGrace, { forApproach: true });
      show({
        ...changes,
        position: travel.position,
        travel,
        action: travel.kind === "walk" ? "idle" : travel.kind,
      });
      return arrived;
    }

    async function returnToCenter() {
      const { travel, wake } = activeReturn;
      const flower = pose.flower;
      if (!reducedMotion && flower) {
        fadeTimer = window.setTimeout(() => show({ flower: null }), flowerFadeDuration);
      }

      // Commit the frozen position before starting the next CSS transition.
      const initialDelay = wake ? CANARY_WAKE_HOP_DURATION : pose.landing ? landingDuration : 34;
      const delay = travel ? initialDelay : Math.max(initialDelay, flower ? flowerFadeDuration : 0);
      if (!await wait(reducedMotion ? 0 : delay)) return;
      if (!reducedMotion && travel) {
        if (wake && travel.kind === "hop") {
          show({ action: "idle" });
          if (!await wait(34)) return;
        }
        const facing = travel.position > pose.position ? 1 : -1;
        if (!await travelTo(travel, { facing, frozen: false, landing: undefined })) return;
      }

      setReturnTrip(null);
      onReturnChange(false);
      if (activeReturn.automaticWake) finishAutomaticWake();
    }

    async function play() {
      if (!await wait(0)) return;
      show(restPose);

      while (!stopped) {
        const search = createCanaryFlowerSearch();
        for (const look of search.looks) {
          if (!await wait(look.delay)) return;
          show({ facing: look.facing, action: look.action });
          if (!await wait(getCanaryActionDuration(look.action))) return;
          show({ action: "idle" });
        }

        const position = pickNextFlowerPosition(lastFlower, Math.random, pose.position);
        const seed = ++flowerSeed.current;
        const flower = { position, seed };
        const grown = wait(flowerLoadTimeout, { seed });
        show({ flower });
        lastFlower = position;
        if (!await grown) {
          if (stopped) return;
          show({ flower: null });
          return;
        }

        const growthTime = performance.now();
        show({ facing: position >= pose.position ? 1 : -1 });
        if (!await wait(search.approachDelay)) return;
        if (Date.now() >= playDeadline) return;

        const travel = getFlowerTravel(position, pose.position, stage.current?.clientWidth, canarySize, flowerSize);
        if (travel) {
          approaching = true;
          onApproachChange(true, playDeadline);
          if (!await travelTo(travel)) return;
          show({ travel: null, action: "idle" });
          approaching = false;
          onApproachChange(false, playDeadline);
          if (startQueuedReturn() || Date.now() >= playDeadline) return;
        }

        if (Math.random() < 0.4) {
          show({ action: "happy" });
          if (!await wait(getCanaryActionDuration("happy"))) return;
          show({ action: "idle" });
        }

        if (!await wait(Math.max(0, FLOWER_LIFETIME - (performance.now() - growthTime)))) return;
        show({ flower: { ...flower, fading: true } });
        if (!await wait(flowerFadeDuration)) return;
        show({ flower: null });
      }
    }

    if (activeReturn) void returnToCenter();
    else void play();
    return () => {
      stopped = true;
      finishWait?.(false);
      window.clearTimeout(fadeTimer);
      if (approaching) onApproachChange(false, playDeadline);
    };
  }, [activeReturn, canarySize, flowerSize, onApproachChange, onReturnChange, playDeadline, reducedMotion, stage]);

  useEffect(() => () => onReturnChange(false), [onReturnChange]);

  const captureSleepPosition = useCallback((button) => {
    if (!button || !finalPlayPose || settlingPose || sleepPosition) return;

    // Preserve the rendered position when stopping the scene.
    const width = button.parentElement?.getBoundingClientRect().width;
    const sprite = finalPlayPose.travel && button.firstElementChild;
    const position = readPosition(button, width, finalPlayPose.position);
    const { facing } = finalPlayPose;

    setSettledScene({
      ...finalPlayPose,
      position,
      frozen: true,
      landing: sprite ? window.getComputedStyle(sprite).transform : undefined,
      travel: null,
      flower: finalPlayPose.flower && { ...finalPlayPose.flower, fading: true },
    });
    onSleepPosition(finalPlayPose.deadline, { position, facing });
  }, [finalPlayPose, onSleepPosition, settlingPose, sleepPosition]);

  useEffect(() => {
    if (!settlingPose?.flower) return;

    const timeout = window.setTimeout(() => {
      setSettledScene((current) => current === settlingPose ? { ...current, flower: null } : current);
    }, flowerFadeDuration);

    return () => window.clearTimeout(timeout);
  }, [settlingPose]);

  const returnPose = activeReturn && (scene?.returnTrip === activeReturn ? scene : activeReturn.pose);
  const activePose = !reducedMotion && playDeadline !== null && scene?.deadline === playDeadline ? scene : restPose;
  const sleepPose = settlingPose ?? (sleepPosition && { ...restPose, ...sleepPosition, frozen: true });
  const pose = returnPose ?? sleepPose ?? finalPlayPose ?? activePose;
  const flower = reducedMotion && deadline !== null ? quietFlower : pose.flower;

  function beginReturn(button, { flower, wake, finishApproach, automaticWake = false }) {
    if (!button || reducedMotion || returnTrip) return;

    const queuedPlayDeadline = finishApproach && pose.travel && arrival.current ? deadline : null;
    const width = button.parentElement.getBoundingClientRect().width;
    const position = queuedPlayDeadline !== null ? pose.travel.position : readPosition(button, width, pose.position);
    const travel = getCanaryTravel(position, restPose.position, width);
    const movingSprite = queuedPlayDeadline === null && pose.travel && button.firstElementChild;
    const transform = movingSprite && window.getComputedStyle(movingSprite).transform;
    const landing = transform && transform !== "none" ? transform : undefined;

    setReturnTrip({
      playDeadline: queuedPlayDeadline,
      travel,
      wake,
      automaticWake,
      pose: {
        ...restPose,
        action: wake ? "hop" : landing && pose.travel.kind === "fly" ? "fly" : "idle",
        facing: pose.facing,
        position,
        frozen: true,
        landing,
        flower: flower && { ...flower, fading: true },
      },
    });
    onReturnChange(true);
  }

  return {
    pose: { ...pose, flower, settled: sleepPose !== null },
    returning: returnTrip !== null,
    beginReturn,
    onFlowerReady,
    captureSleepPosition,
    onApproachMotionEnd,
  };
}
