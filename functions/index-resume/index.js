import { createClient } from '@sanity/client';
import { documentEventHandler } from '@sanity/functions';
import { indexResume } from './resume.js';

export const handler = documentEventHandler(async ({ context, event }) => {
  const client = createClient({ ...context.clientOptions, apiVersion: '2026-07-01', useCdn: false });
  const result = await indexResume(client, event.data._id);
  console.log(`Índice de currículum: ${result.status}.`);
});
