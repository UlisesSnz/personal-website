import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexResume } from './resume.js';

const file = (hash) => ({
  _id: `file-${hash}-pdf`, url: `https://cdn.sanity.io/files/fixture/test/${hash}.pdf`,
  mimeType: 'application/pdf', size: 400,
});

test('a slow extraction cannot publish an older résumé after a replacement', async () => {
  let published = file('aaaa');
  const documents = new Map();
  const oldStarted = Promise.withResolvers();
  const releaseOld = Promise.withResolvers();
  const client = {
    config: () => ({ projectId: 'fixture', dataset: 'test' }),
    fetch: async (_, __, options) => {
      assert.equal(options.perspective, 'published');
      return { language: 'es', file: published };
    },
    getDocument: async (id) => documents.get(id),
    createIfNotExists: async (body) => documents.set(body._id, body),
  };

  const older = indexResume(client, 'profile', { extract: async () => {
    oldStarted.resolve();
    await releaseOld.promise;
    return [{ page: 1, text: 'Old résumé' }];
  } });
  await oldStarted.promise;
  published = file('bbbb');
  assert.deepEqual(await indexResume(client, 'profile', { extract: async () => [{ page: 1, text: 'New résumé' }] }),
    { status: 'indexed', pages: 1 });
  releaseOld.resolve();
  assert.deepEqual(await older, { status: 'replaced' });
  assert.deepEqual([...documents.keys()], ['bugResume.es.file-bbbb-pdf']);
});

test('drafts and unexpected PDF origins are skipped, and unreadable files produce no index', async () => {
  const expected = file('aaaa');
  let published = { ...expected, url: 'https://example.com/aaaa.pdf' };
  const client = {
    config: () => ({ projectId: 'fixture', dataset: 'test' }),
    fetch: async () => ({ file: published }),
    getDocument: async () => null,
    createIfNotExists: async () => assert.fail('Unexpected index write'),
  };

  assert.deepEqual(await indexResume(client, 'drafts.profile'), { status: 'not_published' });
  assert.deepEqual(await indexResume(client, 'profile', { extract: async () => assert.fail('Unexpected PDF read') }),
    { status: 'invalid_asset' });
  published = expected;
  assert.deepEqual(await indexResume(client, 'profile', { extract: async () => [] }), { status: 'no_text' });
  assert.deepEqual(await indexResume(client, 'profile', { write: false, extract: async () => [{ page: 1, text: 'Readable' }] }),
    { status: 'readable', pages: 1 });
});
