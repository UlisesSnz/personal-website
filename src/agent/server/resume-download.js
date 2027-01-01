import 'server-only';

import { isLocaleEnabled } from '@/i18n/runtime';
import { getPublishedResume, isResumeAssetId } from '@/sanity/lib/published-resume';

const headers = { 'Cache-Control': 'no-store' };

export async function serveResumeDownload(request, locale, assetId) {
  if (!isLocaleEnabled(locale) || (assetId !== undefined && !isResumeAssetId(assetId))) {
    return new Response(null, { status: 404, headers });
  }

  const deadline = AbortSignal.timeout(3000);
  let resume;
  try {
    resume = await getPublishedResume(locale, AbortSignal.any([request.signal, deadline]));
  } catch (error) {
    if (request.signal.aborted) throw error;
    return new Response(null, { status: deadline.aborted ? 504 : 503, headers });
  }

  if (assetId !== undefined && resume?.assetId !== assetId) {
    const message = locale === 'es'
      ? 'La versión del currículum citada en esta respuesta ya no está publicada. Puedes consultar la versión vigente desde Inicio.'
      : 'The résumé version cited in this answer is no longer published. You can find the current version on the home page.';
    return new Response(message, { status: 410, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return resume
    ? new Response(null, { status: 307, headers: { ...headers, Location: resume.download } })
    : new Response(null, { status: 404, headers });
}
