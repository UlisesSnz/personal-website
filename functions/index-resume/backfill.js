import { createClient } from '@sanity/client';
import { indexResume } from './resume.js';

const write = process.argv.includes('--write');
const token = write ? process.env.SANITY_API_WRITE_TOKEN : process.env.SANITY_API_READ_TOKEN;
if (write && !token) throw new Error('Falta SANITY_API_WRITE_TOKEN.');

const client = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: '2026-07-01',
  perspective: 'published',
  useCdn: false,
  token,
});
const profiles = await client.fetch(`*[_type == 'profile' && defined(resumeURL.asset._ref)]{_id, "language": coalesce(language, "es")}`);
for (const { _id, language } of profiles) {
  console.log(JSON.stringify({ language, ...await indexResume(client, _id, { write }) }));
}
