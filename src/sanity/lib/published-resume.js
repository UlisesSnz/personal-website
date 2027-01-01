import 'server-only';

import { defineQuery, groq } from 'next-sanity';
import { localizedFilter } from '../public-content-filters';

const publishedProfile = groq`*[_type == "profile" && ${localizedFilter}][0]`;
const resumeAsset = groq`fullName, "file": resumeURL.asset->{_id, url, mimeType}`;
const resumeQuery = defineQuery(groq`${publishedProfile}{${resumeAsset}}`);
const indexedResumeQuery = defineQuery(groq`${publishedProfile}{
  ${resumeAsset},
  "index": *[_id == ("bugResume." + $locale + "." + ^.resumeURL.asset._ref)][0]{assetId, pages}
}`);

const fileId = /^file-([a-f0-9]+)-([a-z0-9]{1,12})$/;

export function isResumeAssetId(assetId) {
  return typeof assetId === 'string' && assetId.length <= 128 && fileId.test(assetId);
}

export async function getPublishedResume(locale, signal, includeText = false) {
  const { client } = await import('./client');
  const token = includeText ? process.env.SANITY_API_READ_TOKEN?.trim() : undefined;
  const reader = token ? client.withConfig({ token }) : client;
  const result = await reader.fetch(token ? indexedResumeQuery : resumeQuery, { locale }, {
    perspective: 'published', useCdn: false, stega: false, cache: 'no-store', signal,
  });
  if (!isResumeAssetId(result?.file?._id)) return null;

  const { projectId, dataset } = client.config();
  const download = resumeDownloadUrl(result.file.url, result.fullName, projectId, dataset, result.file._id);
  if (!download) return null;

  const isPdf = result.file.mimeType === 'application/pdf' && result.file._id.endsWith('-pdf');
  const pages = isPdf && result.index?.assetId === result.file._id && Array.isArray(result.index.pages) ? result.index.pages : [];
  return { assetId: result.file._id, download, pages };
}

function resumeDownloadUrl(value, fullName, projectId, dataset, assetId) {
  const [, hash, extension] = assetId.match(fileId);
  try {
    const url = new URL(value);
    if (url.origin !== 'https://cdn.sanity.io' || url.username || url.password
      || url.pathname !== `/files/${projectId}/${dataset}/${hash}.${extension}`) return null;
    url.search = '';
    url.hash = '';
    url.searchParams.set('dl', `${fullName || 'Ulises Sánchez'} - CV.${extension}`);
    return url.href;
  } catch {
    return null;
  }
}
