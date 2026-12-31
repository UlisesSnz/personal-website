export const FLOWER_LIFETIME = 7600;

const flowerPositions = [0.13, 0.26, 0.39, 0.54, 0.69, 0.84];
const minApproachOffset = 0.04;

export const getFlowerSize = (canarySize) => Math.round(canarySize * 1.16);

export function pickNextFlowerPosition(currentPosition, random = Math.random, canaryPosition = null) {
  const newPositions = flowerPositions.filter(
    (position) => currentPosition === null || Math.abs(position - currentPosition) >= 0.22
  );
  const reachablePositions = newPositions.filter(
    (position) => canaryPosition === null || Math.abs(position - canaryPosition) >= 0.23
  );
  const preferred = reachablePositions.length ? reachablePositions : newPositions;
  const candidates = preferred.length ? preferred : flowerPositions;
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
}

export function getFlowerApproachOffset(stageWidth, canarySize, flowerSize = getFlowerSize(canarySize)) {
  const minimumPixelGap = (canarySize + flowerSize) / 2 + 5;
  if (!stageWidth || stageWidth <= minimumPixelGap) return minApproachOffset;
  return Math.max(minApproachOffset, minimumPixelGap / stageWidth);
}

export function getFlowerApproachCenter(flowerPosition, canaryPosition, stageWidth, canarySize, flowerSize) {
  const side = canaryPosition <= flowerPosition ? -1 : 1;
  const offset = getFlowerApproachOffset(stageWidth, canarySize, flowerSize);
  return Math.min(1, Math.max(0, flowerPosition + side * offset));
}

export function getFlowerTravel(flowerPosition, canaryPosition, stageWidth, canarySize, flowerSize) {
  if (!stageWidth) return null;
  if (Math.abs(flowerPosition - canaryPosition) <= getFlowerApproachOffset(stageWidth, canarySize, flowerSize)) {
    return null;
  }

  const inset = Math.min(0.5, canarySize / (2 * stageWidth));
  const destination = getFlowerApproachCenter(flowerPosition, canaryPosition, stageWidth, canarySize, flowerSize);
  const position = Math.min(1 - inset, Math.max(inset, destination));
  return getCanaryTravel(canaryPosition, position, stageWidth);
}

export function getCanaryTravel(from, position, stageWidth) {
  const distance = Math.abs(position - from) * stageWidth;

  if (distance <= 3) return null;
  if (distance <= 38) {
    const steps = Math.max(2, Math.round(distance / 8));
    return { position, kind: "walk", duration: steps * 145, steps };
  }
  if (distance <= stageWidth * 0.25) {
    return { position, kind: "hop", duration: 680 };
  }
  return { position, kind: "fly", duration: Math.min(1650, 900 + distance * 4) };
}

// Looking around does not depend on the next flower's position.
export const createCanaryFlowerSearch = (random = Math.random) => {
  const firstFacing = random() < 0.5 ? -1 : 1;
  const looks = [
    {
      action: "curious",
      facing: firstFacing,
      delay: 250 + Math.round(random() * 450),
    },
  ];

  if (random() < 0.7) {
    looks.push({
      action: "blink",
      facing: -firstFacing,
      delay: 300 + Math.round(random() * 500),
    });
  }

  return {
    looks,
    approachDelay: 450 + Math.round(random() * 950),
  };
};
