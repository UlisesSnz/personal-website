import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    migratePublicationVisibility,
    planPublicationVisibilityMigration,
} from './migrate-publication-visibility.mjs';

const variants = [
    { _id: 'older-article', _rev: 'a1', _type: 'article' },
    { _id: 'drafts.older-article', _rev: 'a2', _type: 'article', readyToPublish: null },
    { _id: 'unlisted-article', _rev: 'b1', _type: 'article', readyToPublish: false },
    { _id: 'versions.release.unlisted-article', _rev: 'b2', _type: 'article' },
    { _id: 'drafts.draft-only', _rev: 'c1', _type: 'article' },
    { _id: 'legacy-project', _rev: 'd1', _type: 'project', readyToPublish: false },
    { _id: 'drafts.legacy-project', _rev: 'd2', _type: 'project', indexPage: true },
    { _id: 'older-project', _rev: 'e1', _type: 'project', hideFromProjects: true },
];

test('preserves published choices and backfills missing draft and release values', () => {
    const plan = planPublicationVisibilityMigration(variants);

    assert.deepEqual(plan.patches, [
        { id: 'older-article', revision: 'a1', field: 'readyToPublish', value: true },
        { id: 'drafts.older-article', revision: 'a2', field: 'readyToPublish', value: true },
        { id: 'versions.release.unlisted-article', revision: 'b2', field: 'readyToPublish', value: false },
        { id: 'drafts.draft-only', revision: 'c1', field: 'readyToPublish', value: false },
        { id: 'older-project', revision: 'e1', field: 'indexPage', value: true },
    ]);
    assert.equal(plan.publishedReady, 2);
    assert.equal(plan.expectedReadiness.get('legacy-project'), false);
    assert.equal(plan.expectedReadiness.get('drafts.legacy-project'), true);
});

test('simulates before writing and can be applied repeatedly without extra patches', async () => {
    let documents = structuredClone(variants);
    let transactions = 0;
    const client = {
        fetch: async () => structuredClone(documents),
        transaction() {
            transactions += 1;
            const patches = [];
            return {
                patch(id, update) {
                    const patch = {
                        ifRevisionId(revision) {
                            assert.equal(revision, documents.find((doc) => doc._id === id)._rev);
                            return this;
                        },
                        set(values) {
                            patches.push({ id, values });
                            return this;
                        },
                    };
                    update(patch);
                    return this;
                },
                async commit({ visibility }) {
                    assert.equal(visibility, 'sync');
                    documents = documents.map((doc) => ({ ...doc, ...patches.find((patch) => patch.id === doc._id)?.values }));
                },
            };
        },
    };
    const log = () => {};

    await migratePublicationVisibility(client, { log });
    assert.equal(transactions, 0);
    await migratePublicationVisibility(client, { apply: true, log });
    assert.equal(documents.find((doc) => doc._id === 'older-project').hideFromProjects, true);
    await migratePublicationVisibility(client, { apply: true, log });
    assert.equal(transactions, 1);
});
