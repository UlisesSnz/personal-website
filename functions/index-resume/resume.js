const maxBytes = 6 * 1024 * 1024;
const maxPages = 24;
const profileQuery = `*[_id == $id && _type == "profile"][0]{language, "file": resumeURL.asset->{_id, url, mimeType, size}}`;

async function readPdf(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error('No se pudo leer el PDF del currículum.');

  const buffer = new Uint8Array(maxBytes);
  let size = 0;
  for await (const chunk of response.body) {
    if (size + chunk.byteLength > maxBytes) return null;
    buffer.set(chunk, size);
    size += chunk.byteLength;
  }
  if (new TextDecoder().decode(buffer.subarray(0, 5)) !== '%PDF-') return null;
  return buffer.slice(0, size);
}

export async function readResumePages(url) {
  const bytes = await readPdf(url);
  if (!bytes) return [];
  const { extractText, getDocumentProxy } = await import('unpdf');
  const document = await getDocumentProxy(bytes, { isEvalSupported: false });
  try {
    if (document.numPages > maxPages) return [];
    const { text } = await extractText(document, { mergePages: false });
    return text.map((value, i) => ({ page: i + 1, text: value.trim().slice(0, 6000) })).filter((entry) => entry.text);
  } finally {
    await document.loadingTask.destroy();
  }
}

export async function indexResume(client, id, { write = true, extract = readResumePages } = {}) {
  if (typeof id !== 'string' || /^(?:drafts|versions)\./.test(id)) return { status: 'not_published' };
  const options = { perspective: 'published', useCdn: false, signal: AbortSignal.timeout(5000) };
  const profile = await client.fetch(profileQuery, { id }, options);
  const locale = profile?.language ?? 'es';
  const file = profile?.file;
  if (!file || !['es', 'en'].includes(locale) || file.mimeType !== 'application/pdf'
    || !/^file-[a-f0-9]+-pdf$/.test(file._id) || !(file.size > 0 && file.size <= maxBytes)) {
    return { status: 'no_pdf' };
  }

  const { projectId, dataset } = client.config();
  const expectedUrl = `https://cdn.sanity.io/files/${projectId}/${dataset}/${file._id.slice(5, -4)}.pdf`;
  if (file.url !== expectedUrl) return { status: 'invalid_asset' };
  const indexId = `bugResume.${locale}.${file._id}`;
  if (write && await client.getDocument(indexId)) return { status: 'already_indexed' };

  const pages = await extract(file.url);
  if (!pages.length) return { status: 'no_text' };
  if (write) {
    const current = await client.fetch(profileQuery, { id }, { ...options, signal: AbortSignal.timeout(5000) });
    if (current?.file?._id !== file._id || (current.language ?? 'es') !== locale) return { status: 'replaced' };
    // The asset ID keeps concurrent or delayed executions from replacing another PDF's index.
    await client.createIfNotExists({ _id: indexId, _type: 'bugResume', language: locale, assetId: file._id, pages });
  }
  return { status: write ? 'indexed' : 'readable', pages: pages.length };
}
