import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Offline generate/build needs no database. Migrations require an explicit target.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node --import tsx prisma/seed.ts' },
  ...(process.env.DATABASE_URL && { datasource: { url: process.env.DATABASE_URL } }),
});
