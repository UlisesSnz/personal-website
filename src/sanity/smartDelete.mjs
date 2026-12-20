export const SMART_DELETE_TYPES = ['education', 'job', 'project', 'article', 'category', 'comment'];
export const SMART_DELETE_API_VERSION = '2025-02-19';

const METADATA_TYPE = 'translation.metadata';

export function publishedId(id) {
  return id.replace(/^drafts\./, '').replace(/^versions\.[^.]+\./, '');
}

function isReleaseVersion(document) {
  return document._id.startsWith('versions.');
}

function uniqueDocuments(documents) {
  return [...new Map(documents.map(document => [document._id, document])).values()];
}

function describe(document) {
  return {
    id: document._id,
    type: document._type,
    language: document.language,
    label: document.title || document.name || document._id,
  };
}

// The raw perspective is required to see references in drafts and release versions.
async function readVersions(client, ids) {
  if (!ids.length) return [];
  const params = Object.fromEntries(ids.map((id, index) => [`id${index}`, id]));
  const filter = ids.map((_, index) => `sanity::versionOf($id${index})`).join(' || ');
  return client.fetch(`*[${filter}]`, params);
}

function referenceIds(ids, documents) {
  return [...new Set([...ids, ...ids.map(id => `drafts.${id}`), ...documents.map(doc => doc._id)])];
}

async function readIncoming(client, ids) {
  if (!ids.length) return [];
  return client.fetch('*[references($ids)]', {ids});
}

function translationReferences(metadata) {
  return Array.isArray(metadata.translations)
    ? metadata.translations.flatMap(entry => typeof entry?.value?._ref === 'string' ? [entry.value._ref] : [])
    : [];
}

async function readGroup(client, id, schemaType) {
  const sourceVersions = await readVersions(client, [id]);
  if (!sourceVersions.some(document => document._type === schemaType)) {
    throw new Error('El documento ya no existe o no se puede consultar.');
  }

  const incoming = await readIncoming(client, referenceIds([id], sourceVersions));
  const groupIds = [...new Set(incoming.filter(doc => doc._type === METADATA_TYPE).map(doc => publishedId(doc._id)))];
  const metadata = await readVersions(client, groupIds);
  const memberIds = [...new Set([id, ...metadata.flatMap(translationReferences).map(publishedId)])];
  const memberVersions = await readVersions(client, memberIds);
  const options = memberIds.flatMap(memberId => {
    const versions = memberVersions.filter(doc => publishedId(doc._id) === memberId && doc._type === schemaType);
    const document = versions.find(doc => doc._id === `drafts.${memberId}`)
      || versions.find(doc => doc._id === memberId)
      || versions[0];
    return document ? [{...describe(document), id: memberId}] : [];
  });

  return {groupIds, options};
}

function matchingReferences(value, ids, result = []) {
  if (!value || typeof value !== 'object') return result;
  if (typeof value._ref === 'string' && ids.has(value._ref)) result.push(value);
  for (const child of Object.values(value)) matchingReferences(child, ids, result);
  return result;
}

/** Builds guarded mutations without writing anything to Sanity. */
export function buildDeletionPlan({selectedIds, documents, groupIds = [], schemaType}) {
  const selected = new Set(selectedIds);
  const targets = documents.filter(doc => selected.has(publishedId(doc._id)));
  const targetRefs = new Set(referenceIds(selectedIds, targets));
  const metadata = documents.filter(doc => doc._type === METADATA_TYPE && groupIds.includes(publishedId(doc._id)));
  const blockers = [];
  const remove = new Map();
  const patches = new Map();

  if (groupIds.length > 1) {
    blockers.push({label: 'Traducciones', reason: 'El documento pertenece a varios grupos de traducción. Revisa los grupos antes de eliminarlo.'});
  }
  for (const id of selected) {
    if (!targets.some(doc => publishedId(doc._id) === id && doc._type === schemaType)) {
      blockers.push({id, label: id, reason: 'El documento seleccionado ya no está disponible.'});
    }
  }
  for (const target of targets) {
    if (target._type !== schemaType) {
      blockers.push({...describe(target), reason: 'El tipo de documento no coincide con el contenido seleccionado.'});
    } else if (isReleaseVersion(target)) {
      blockers.push({...describe(target), reason: 'Tiene una versión en un release. Resuélvela desde Releases antes de eliminar el contenido.'});
    } else {
      remove.set(target._id, target);
    }
  }

  // Work out which metadata will be deleted before checking incoming references to it.
  for (const document of metadata) {
    const entries = document.translations;
    if (isReleaseVersion(document)) {
      if (selected.size) blockers.push({...describe(document), reason: 'El grupo de traducciones tiene una versión en un release.'});
      continue;
    }
    if (!Array.isArray(entries)) continue;
    const remaining = entries.filter(entry => !targetRefs.has(entry?.value?._ref));
    const groupReferences = metadata.filter(member => publishedId(member._id) === publishedId(document._id)).flatMap(translationReferences);
    const entireGroupSelected = groupReferences.length && groupReferences.every(id => targetRefs.has(id));
    if ((remaining.length !== entries.length || entireGroupSelected) && !remaining.some(entry => entry?.value?._ref)) {
      remove.set(document._id, document);
    }
  }

  const deletedMetadata = [...remove.values()].filter(doc => doc._type === METADATA_TYPE);
  const removedGroupIds = [...new Set(deletedMetadata.map(doc => publishedId(doc._id)))]
    .filter(id => metadata.filter(doc => publishedId(doc._id) === id).every(doc => remove.has(doc._id)));
  const affectedRefs = new Set([...targetRefs, ...referenceIds(removedGroupIds, deletedMetadata)]);

  for (const document of documents) {
    if (remove.has(document._id)) continue;
    const references = matchingReferences(document, affectedRefs);
    if (!references.length) continue;

    const description = describe(document);
    if (isReleaseVersion(document)) {
      if (!blockers.some(blocker => blocker.id === document._id)) {
        blockers.push({...description, reason: 'Una versión en un release contiene esta referencia. Resuélvela antes de continuar.'});
      }
      continue;
    }

    // Only clean up relationships whose meaning is known to the application.
    let allowed = [];
    let patch;
    let reason;
    if (document._type === METADATA_TYPE && groupIds.includes(publishedId(document._id)) && Array.isArray(document.translations)) {
      allowed = document.translations.map(entry => entry?.value).filter(ref => targetRefs.has(ref?._ref));
      patch = {set: {translations: document.translations.filter(entry => !targetRefs.has(entry?.value?._ref))}};
      reason = 'Retirar las traducciones seleccionadas del grupo.';
    } else if (schemaType === 'category' && ['article', 'project'].includes(document._type) && Array.isArray(document.categories)) {
      allowed = document.categories.filter(ref => targetRefs.has(ref?._ref));
      patch = {set: {categories: document.categories.filter(ref => !targetRefs.has(ref?._ref))}};
      reason = 'Retirar las categorías seleccionadas y conservar el contenido.';
    } else if (['article', 'project'].includes(schemaType) && document._type === 'comment' && targetRefs.has(document.relatedDocument?._ref)) {
      allowed = [document.relatedDocument];
      patch = {unset: ['relatedDocument']};
      reason = 'Conservar el comentario en Sanity y desvincularlo del contenido.';
    }

    if (!patch || references.some(ref => !allowed.includes(ref))) {
      blockers.push({...description, reason: 'Contiene una referencia que requiere resolución manual.'});
    } else {
      patches.set(document._id, {document, patch, reason});
    }
  }

  const byId = (a, b) => a._id.localeCompare(b._id);
  const patchEntries = [...patches.values()].sort((a, b) => byId(a.document, b.document));
  // Content Lake enforces strong references as mutations are applied, so
  // delete translation groups before the documents they reference.
  const deletions = [...remove.values()].sort((a, b) =>
    Number(b._type === METADATA_TYPE) - Number(a._type === METADATA_TYPE) || byId(a, b)
  );
  const mutations = [
    ...patchEntries.map(({document, patch}) => ({patch: {id: document._id, ifRevisionID: document._rev, ...patch}})),
    ...deletions.map(document => ({delete: {id: document._id, ifRevisionID: document._rev}})),
  ];

  return {
    deletions: deletions.map(describe),
    changes: patchEntries.map(({document, reason}) => ({...describe(document), reason})),
    blockers: blockers.sort((a, b) => (a.id || '').localeCompare(b.id || '')),
    mutations,
  };
}

export async function inspectDeletion(client, documentId, schemaType, selectedIds = [publishedId(documentId)]) {
  if (!SMART_DELETE_TYPES.includes(schemaType)) throw new Error('Este tipo de documento requiere su propio flujo de gestión.');
  const id = publishedId(documentId);
  const {groupIds, options} = await readGroup(client, id, schemaType);
  const selected = [...new Set(selectedIds)].sort();
  if (selected.some(memberId => !options.some(option => option.id === memberId))) {
    throw new Error('Las traducciones disponibles han cambiado. Vuelve a abrir el diálogo.');
  }
  const versions = await readVersions(client, [...new Set([...selected, ...groupIds])]);
  const incoming = await readIncoming(client, referenceIds([...selected, ...groupIds], versions));
  const documents = uniqueDocuments([...versions, ...incoming]);
  const plan = buildDeletionPlan({selectedIds: selected, documents, groupIds, schemaType});
  return {options: options.sort((a, b) => a.id.localeCompare(b.id)), selected, ...plan};
}

export async function executeDeletion(client, plan) {
  if (plan.blockers.length || !plan.selected.length || !plan.mutations.length) {
    throw new Error('La eliminación tiene dependencias pendientes o no hay contenido seleccionado.');
  }
  return client.mutate(plan.mutations, {visibility: 'sync'});
}
