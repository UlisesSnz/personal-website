import { pathToFileURL } from 'node:url';
import nextEnv from '@next/env';
import { createClient } from 'next-sanity';
import { getPublishedId } from 'sanity';
import { readyToPublishFields } from '../src/sanity/publicationVisibility.mjs';

const documentsQuery = `*[_type in ["article", "project"]]{_id, _rev, _type, readyToPublish, indexPage}`;

function storedReadiness(document) {
    const field = readyToPublishFields[document._type];
    const value = document[field] ?? (document._type === 'project' ? document.readyToPublish : undefined);

    if (value != null && typeof value !== 'boolean') {
        throw new Error(`${document._id}: valor de Ready to Publish inválido.`);
    }

    return value;
}

export function planPublicationVisibilityMigration(documents) {
    const publishedReadiness = new Map();
    for (const document of documents) {
        if (document._id === getPublishedId(document._id)) {
            publishedReadiness.set(document._id, storedReadiness(document) ?? true);
        }
    }

    const expectedReadiness = new Map();
    const patches = [];
    for (const document of documents) {
        const current = storedReadiness(document);
        const value = current ?? publishedReadiness.get(getPublishedId(document._id)) ?? false;
        expectedReadiness.set(document._id, value);

        if (current == null) {
            patches.push({
                id: document._id,
                revision: document._rev,
                field: readyToPublishFields[document._type],
                value,
            });
        }
    }

    return { patches, expectedReadiness, publishedReady: [...publishedReadiness.values()].filter(Boolean).length };
}

export async function migratePublicationVisibility(client, { apply = false, log = console.log } = {}) {
    const documents = await client.fetch(documentsQuery);
    const plan = planPublicationVisibilityMigration(documents);

    log(`${documents.length} variantes revisadas. ${plan.patches.length} indicadores faltantes.`);
    log(`${plan.publishedReady} documentos publicados conservarán Ready to Publish activado.`);
    for (const { id, field, value } of plan.patches) {
        log(`${id}: ${field} = ${value}`);
    }

    if (!apply || plan.patches.length === 0) return plan;

    let transaction = client.transaction();
    for (const { id, revision, field, value } of plan.patches) {
        transaction = transaction.patch(id, (patch) => patch.ifRevisionId(revision).set({ [field]: value }));
    }
    await transaction.commit({ visibility: 'sync' });

    const updated = await client.fetch(documentsQuery);
    const updatedReadiness = new Map(updated.map((document) => [document._id, storedReadiness(document)]));
    for (const [id, expected] of plan.expectedReadiness) {
        if (updatedReadiness.get(id) !== expected) {
            throw new Error(`${id}: no coincide con la visibilidad esperada. Revisa el dataset antes de desplegar.`);
        }
    }
    if (planPublicationVisibilityMigration(updated).patches.length > 0) {
        throw new Error('Quedan indicadores sin migrar. Vuelve a ejecutar la simulación antes de desplegar.');
    }

    log(`Migración verificada en ${plan.patches.length} variantes.`);
    return plan;
}

async function main() {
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

    const client = createClient({ projectId, dataset, token, apiVersion: '2026-07-01', useCdn: false, perspective: 'raw' });
    console.log(`${apply ? 'Aplicación' : 'Simulación'} en ${projectId}/${dataset}.`);
    await migratePublicationVisibility(client, { apply });

    if (!apply) {
        console.log('Usa --apply para materializar los valores antes de desplegar el nuevo estado inicial.');
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    try {
        await main();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
