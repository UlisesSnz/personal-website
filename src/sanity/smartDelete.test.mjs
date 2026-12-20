import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDeletionPlan, executeDeletion, inspectDeletion, publishedId} from './smartDelete.mjs';

const ref = id => ({_type: 'reference', _ref: id});
const doc = (_id, _type, fields = {}) => ({_id, _type, _rev: `rev-${_id}`, ...fields});
const translation = (language, id) => ({_key: language, language, value: ref(id)});

const es = doc('education-es', 'education', {language: 'es', name: 'Curso'});
const en = doc('education-en', 'education', {language: 'en', name: 'Course'});
const metadata = doc('metadata', 'translation.metadata', {translations: [translation('es', es._id), translation('en', en._id)]});

function educationPlan(selectedIds, documents = [es, en, metadata]) {
  return buildDeletionPlan({selectedIds, documents, groupIds: [metadata._id], schemaType: 'education'});
}

test('deletes only the selected language and patches its translation metadata', () => {
  const plan = educationPlan([es._id]);
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.mutations, [
    {patch: {id: metadata._id, ifRevisionID: metadata._rev, set: {translations: [translation('en', en._id)]}}},
    {delete: {id: es._id, ifRevisionID: es._rev}},
  ]);
});

test('deletes the complete translation group, including any draft, in one plan', () => {
  const draft = doc(`drafts.${es._id}`, 'education', {language: 'es'});
  const emptyMetadataDraft = doc('drafts.metadata', 'translation.metadata', {translations: []});
  const plan = educationPlan([es._id, en._id], [es, en, metadata, draft, emptyMetadataDraft]);
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(new Set(plan.deletions.map(item => item.id)), new Set([es._id, en._id, draft._id, metadata._id, emptyMetadataDraft._id]));
  assert.deepEqual(new Set(plan.mutations.slice(0, 2).map(mutation => mutation.delete.id)), new Set([metadata._id, emptyMetadataDraft._id]));
  assert.ok(plan.mutations.every(mutation => mutation.delete.ifRevisionID));
});

test('removes only selected category references from published and draft content', () => {
  const category = doc('category', 'category');
  const otherReference = {...ref('other'), _key: 'keep'};
  const article = doc('article', 'article', {categories: [{...ref(category._id), _key: 'remove'}, otherReference]});
  const project = doc('drafts.project', 'project', {categories: [ref(category._id)]});
  const plan = buildDeletionPlan({selectedIds: [category._id], documents: [category, article, project], schemaType: 'category'});
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.mutations.filter(mutation => mutation.patch).map(mutation => mutation.patch.set.categories), [[otherReference], []]);
  assert.equal(plan.deletions.length, 1);
});

test('preserves and detaches comments when their article is deleted', () => {
  const article = doc('post', 'article');
  const comment = doc('comment', 'comment', {comment: 'Hola', relatedDocument: ref(article._id)});
  const plan = buildDeletionPlan({selectedIds: [article._id], documents: [article, comment], schemaType: 'article'});
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.mutations[0], {patch: {id: comment._id, ifRevisionID: comment._rev, unset: ['relatedDocument']}});
  assert.deepEqual(plan.deletions.map(item => item.id), [article._id]);
});

test('blocks an unknown reference even if the same document has a known optional reference', async () => {
  const category = doc('category', 'category');
  const article = doc('article', 'article', {categories: [ref(category._id)], extra: {linked: ref(category._id)}});
  const plan = buildDeletionPlan({selectedIds: [category._id], documents: [category, article], schemaType: 'category'});
  assert.equal(plan.blockers[0].id, article._id);
  assert.equal(plan.changes.length, 0);
  await assert.rejects(() => executeDeletion({mutate: () => assert.fail('No mutation expected')}, {...plan, selected: [category._id]}));
});

test('blocks releases and unknown references to metadata that would be deleted', () => {
  const version = doc('versions.release.education-es', 'education');
  const other = doc('some-document', 'unknown', {group: ref(metadata._id)});
  const plan = educationPlan([es._id, en._id], [es, en, metadata, version, other]);
  assert.equal(publishedId(version._id), es._id);
  assert.deepEqual(new Set(plan.blockers.map(item => item.id)), new Set([version._id, other._id]));
});

test('inspects every selected document and submits the entire guarded plan as one mutation request', async () => {
  const documents = [es, en, metadata];
  const client = {
    fetch: async (query, params) => {
      if (query.includes('sanity::versionOf')) return documents.filter(document => Object.values(params).includes(publishedId(document._id)));
      return documents.filter(document => document.translations?.some(entry => params.ids.includes(entry.value._ref)));
    },
    mutate: async (mutations, options) => {
      assert.deepEqual(mutations, educationPlan([es._id, en._id]).mutations);
      assert.deepEqual(options, {visibility: 'sync'});
      return {transactionId: 'transaction'};
    },
  };
  const plan = await inspectDeletion(client, es._id, 'education', [es._id, en._id]);
  assert.deepEqual(new Set(plan.options.map(option => option.id)), new Set([es._id, en._id]));
  assert.equal((await executeDeletion(client, plan)).transactionId, 'transaction');
});
