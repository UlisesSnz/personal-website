const LEGACY_STATISTICS = [
    { key: 'programmingLanguagesLearned', label: 'programmingLanguages' },
    { key: 'completedProjects', label: 'completedProjects' },
    { key: 'technologiesLearned', label: 'technologies' },
];

export function getDeveloperStatisticSuffix(hidePlusSign) {
    return hidePlusSign === true ? '' : '+';
}

export function getDeveloperStatistics(statistics, translate) {
    if (Array.isArray(statistics)) return statistics;
    if (!statistics || typeof statistics !== 'object') return [];

    // Keep legacy profiles visible until their statistics are migrated.
    return LEGACY_STATISTICS.map(({ key, label }) => ({
        _key: key,
        _type: 'developerStatisticItem',
        value: statistics[key] ?? 0,
        label: translate(label),
    }));
}
