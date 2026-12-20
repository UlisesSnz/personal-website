import { readFile } from 'node:fs/promises';
import nextEnv from '@next/env';
import { createClient } from 'next-sanity';
import { getDeveloperStatistics } from '../src/sanity/developerStatistics.mjs';

nextEnv.loadEnvConfig(process.cwd());

const apply = process.argv.includes('--apply');
const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const token = apply
    ? process.env.SANITY_API_WRITE_TOKEN
    : process.env.SANITY_API_READ_TOKEN || process.env.SANITY_API_WRITE_TOKEN;

if (!projectId || !dataset || !token) {
    throw new Error('Configura el proyecto, el dataset y el token de Sanity para ejecutar la migración.');
}

const client = createClient({
    projectId,
    dataset,
    token,
    apiVersion: '2026-07-01',
    useCdn: false,
    perspective: 'raw',
});

const profilesQuery = `*[
    _type == "profile" &&
    (language in ["es", "en"] || !defined(language)) &&
    !(_id in path("versions.**"))
]{_id, _rev, language, developerStatistic}`;

const translations = Object.fromEntries(await Promise.all(['es', 'en'].map(async (language) => {
    const messages = JSON.parse(await readFile(new URL(`../messages/${language}.json`, import.meta.url), 'utf8'));
    return [language, messages.About];
})));

async function migrate() {
    const profiles = await client.fetch(profilesQuery);
    const migration = profiles.flatMap((profile) => {
        const statistics = profile.developerStatistic;
        if (statistics == null || Array.isArray(statistics)) return [];

        if (typeof statistics !== 'object') {
            throw new Error(`${profile._id}: formato de estadísticas desconocido.`);
        }

        const language = profile.language ?? 'es';
        const items = getDeveloperStatistics(statistics, (key) => translations[language][key]);

        if (items.some(({ label, value }) => !label || !Number.isInteger(value) || value < 0)) {
            throw new Error(`${profile._id}: contiene estadísticas con valores no válidos. Revísalas antes de migrar.`);
        }

        return [{ profile, items }];
    });

    console.log(`Destino: ${projectId}/${dataset}`);
    console.log(`${profiles.length} perfiles revisados (incluye borradores), ${migration.length} pendientes de migración.`);
    for (const { profile, items } of migration) {
        console.log(`${profile._id} (${profile.language ?? 'es'})`);
        items.forEach(({ value, label }) => console.log(`  ${value}+ ${label}`));
    }

    if (!apply) {
        console.log('Simulación finalizada. Usa --apply después de desplegar el frontend compatible.');
        return;
    }

    if (migration.length === 0) {
        console.log('No hay estadísticas pendientes de migración.');
        return;
    }

    // All profile revisions must still match so neither language nor a draft can be partially migrated.
    let transaction = client.transaction();
    for (const { profile, items } of migration) {
        transaction = transaction.patch(profile._id, (patch) => patch
            .ifRevisionId(profile._rev)
            .set({ developerStatistic: items }));
    }

    await transaction.commit({ visibility: 'sync' });

    const updatedProfiles = await client.fetch(profilesQuery);
    for (const { profile, items } of migration) {
        const updated = updatedProfiles.find(({ _id }) => _id === profile._id)?.developerStatistic;
        const matches = Array.isArray(updated) && updated.length === items.length && items.every((item, index) =>
            updated[index]._key === item._key &&
            updated[index].value === item.value &&
            updated[index].label === item.label
        );
        if (!matches) throw new Error(`${profile._id}: revisa las estadísticas actualizadas en Studio.`);
    }

    console.log(`Migración aplicada y verificada en ${migration.length} perfiles.`);
}

try {
    await migrate();
} catch (error) {
    // The SDK error object can contain request headers, including the API token.
    console.error(`La migración no se completó: ${String(error.message).replaceAll(token, '[redacted]')}`);
    process.exitCode = 1;
}
