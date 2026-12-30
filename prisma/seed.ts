import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { parseEnv } from '../src/config/env.js';
import { createDatabase } from '../src/platform/db/client.js';

const config = parseEnv();
if (config.environment === 'production') throw new Error('Seeding is disabled in production.');
const db = createDatabase(config);
try {
  // Only execute the static, checked-in SQL batch. No input is interpolated.
  const library = await readFile(new URL('./library-seed.sql', import.meta.url), 'utf8');
  await db.client.$transaction([db.client.$executeRawUnsafe(library)]);
  const user = await db.client.user.upsert({
    where: { issuer_subject: { issuer: config.authIssuer, subject: 'demo-user' } },
    create: { issuer: config.authIssuer, subject: 'demo-user', displayName: 'Demo User' },
    update: {},
  });
  // Stable demo ID makes repeated explicit seed calls idempotent.
  await db.client.task.upsert({
    where: { id: '00000000-0000-4000-8000-000000000001' },
    create: {
      id: '00000000-0000-4000-8000-000000000001',
      ownerId: user.id,
      title: 'Explore the boilerplate',
    },
    update: {},
  });
  console.log('Development seed completed.');
} finally {
  await db.close();
}
