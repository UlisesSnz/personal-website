import assert from "node:assert/strict";
import test from "node:test";
import {
  createCanaryFlowerSearch,
  getCanaryTravel,
  getFlowerTravel,
  pickNextFlowerPosition,
} from "./canaryFlowerSearch.js";

test("searches vary between one glance and looking in both directions", () => {
  const shortSearch = createCanaryFlowerSearch(() => 1);
  const fullSearch = createCanaryFlowerSearch(() => 0);

  assert.equal(shortSearch.looks.length, 1);
  assert.equal(fullSearch.looks.length, 2);
  assert.equal(fullSearch.looks[1].facing, -fullSearch.looks[0].facing);
  assert.notEqual(shortSearch.looks[0].facing, fullSearch.looks[0].facing);
});

test("returning from either side uses the same gaits and targets the center", () => {
  for (const side of [-1, 1]) {
    const from = [0.05, 0.2, 0.3].map((distance) => 0.5 + side * distance);
    const moves = from.map((position) => getCanaryTravel(position, 0.5, 312));

    assert.deepEqual(moves.map(({ kind }) => kind), ["walk", "hop", "fly"]);
    assert.ok(moves.every(({ position }) => position === 0.5));
  }
  assert.equal(getCanaryTravel(0.5, 0.5, 312), null);
});

test("search stays brief and uses stationary gestures before approaching", () => {
  for (let i = 0; i <= 100; i += 1) {
    const plan = createCanaryFlowerSearch(() => i / 100);
    assert(plan.approachDelay >= 450 && plan.approachDelay <= 1400);
    for (const look of plan.looks) {
      assert(["curious", "blink"].includes(look.action));
      assert([-1, 1].includes(look.facing));
      assert(look.delay >= 250 && look.delay <= 800);
    }
    // Even the longest search leaves time to travel during the flower's life.
    const searchDuration = plan.looks.reduce(
      (total, look) => total + look.delay + (look.action === "curious" ? 760 : 450),
      plan.approachDelay
    );
    assert(searchDuration + 1650 < 7600);
  }
});

test("a new flower appears away from the last flower and the bird when possible", () => {
  for (const seed of [0, 0.5, 1]) {
    const position = pickNextFlowerPosition(0.84, () => seed, 0.66);
    assert.ok(Math.abs(position - 0.84) >= 0.22);
    assert.ok(Math.abs(position - 0.66) >= 0.23);
  }
});

test("the approach changes with distance and leaves a gap beside the flower", () => {
  const width = 312;
  const from = 0.13;
  const flowers = [0.39, 0.54, 0.84];
  const moves = flowers.map((flower) => getFlowerTravel(flower, from, width, 56, 46));

  assert.deepEqual(moves.map(({ kind }) => kind), ["walk", "hop", "fly"]);
  assert.ok(moves[0].steps > 1);
  for (const [index, move] of moves.entries()) {
    assert.ok(move.position > from);
    assert.ok((flowers[index] - move.position) * width >= 55);
  }
  assert.equal(getFlowerTravel(0.54, 0.50, width, 56, 46), null);
  assert.ok(getFlowerTravel(0.13, 0.84, 272, 56, 46).position < 0.84);
});
