import { serveResumeDownload } from '@/agent/server/resume-download';

export async function GET(request, { params }) {
  const { locale } = await params;
  return serveResumeDownload(request, locale);
}
