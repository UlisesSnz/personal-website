import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicationDuplicateAction } from './publicationVisibility.mjs';

function duplicateAction({ document, mapDocument }) {
  return mapDocument(document);
}
duplicateAction.action = 'duplicate';

test('copies articles with readiness off, including when the original lacked a flag', () => {
  const duplicate = createPublicationDuplicateAction(duplicateAction);
  const listed = { _type: 'article', readyToPublish: true, name: 'Article' };
  const older = { _type: 'article', name: 'Older article' };

  assert.equal(duplicate.action, 'duplicate');
  assert.deepEqual(duplicate({ document: listed }), { ...listed, readyToPublish: false });
  assert.deepEqual(duplicate({ document: older }), { ...older, readyToPublish: false });
  assert.equal(listed.readyToPublish, true);
});

test('sets the project flag explicitly even when the source uses a legacy flag', () => {
  const duplicate = createPublicationDuplicateAction(duplicateAction);
  const source = { _type: 'project', readyToPublish: true, hideFromProjects: true, name: 'Project' };

  assert.deepEqual(duplicate({ document: source }), { ...source, indexPage: false });
  assert.deepEqual(duplicate({
    document: { ...source, indexPage: true },
    mapDocument: (document) => ({ ...document, name: 'New name' }),
  }), { ...source, name: 'New name', indexPage: false });
});
