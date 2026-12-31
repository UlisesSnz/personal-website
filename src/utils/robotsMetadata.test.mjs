import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRobotsMetadata } from './robotsMetadata.mjs';

test('disables indexing of unlisted pages for both general crawlers and Googlebot', () => {
  const robots = buildRobotsMetadata({ isPreview: false, index: false });

  assert.equal(robots.index, false);
  assert.equal(robots.googleBot.index, false);
  assert.equal(robots.follow, true);
  assert.equal(buildRobotsMetadata({ isPreview: false }).googleBot.index, true);
});

test('disables indexing and following links in draft preview', () => {
  assert.deepEqual(buildRobotsMetadata({ isPreview: true }), {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  });
});
