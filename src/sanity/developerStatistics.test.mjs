import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDeveloperStatistics, getDeveloperStatisticSuffix } from './developerStatistics.mjs';

const legacy = { technologiesLearned: 12, completedProjects: 10, programmingLanguagesLearned: 2 };

test('preserves the legacy order, numbers and translated labels for each profile', async () => {
    for (const locale of ['es', 'en']) {
        const messages = JSON.parse(await readFile(new URL(`../../messages/${locale}.json`, import.meta.url), 'utf8'));
        const items = getDeveloperStatistics(legacy, (key) => messages.About[key]);

        assert.deepEqual(items.map(({ value }) => value), [2, 10, 12]);
        assert.deepEqual(items.map(({ label }) => label), [
            messages.About.programmingLanguages,
            messages.About.completedProjects,
            messages.About.technologies,
        ]);
        assert.equal(new Set(items.map(({ _key }) => _key)).size, 3);
        assert.ok(items.every(({ _type }) => _type === 'developerStatisticItem'));
    }
});

test('uses the CMS labels and order for any number of list items', () => {
    const items = [
        { _key: 'c', value: 0, label: 'Skills', hidePlusSign: true },
        { _key: 'b', value: 10, label: 'Projects', hidePlusSign: false },
        { _key: 'a', value: 2, label: 'Skills' },
        { _key: 'd', value: 4, label: 'Articles' },
    ];
    const translate = () => assert.fail('New lists should not use legacy translations');

    for (const statistics of [[], items.slice(0, 1), items.slice(0, 3), items]) {
        assert.deepEqual(getDeveloperStatistics(statistics, translate), statistics);
    }
    assert.deepEqual(getDeveloperStatistics(null, translate), []);
    assert.deepEqual(getDeveloperStatistics(undefined, translate), []);
});

test('shows the plus sign by default and hides it when the checkbox is selected', () => {
    assert.equal(getDeveloperStatisticSuffix(undefined), '+');
    assert.equal(getDeveloperStatisticSuffix(false), '+');
    assert.equal(getDeveloperStatisticSuffix(true), '');
});
