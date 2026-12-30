import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Offline generate/build needs no database. Migrations require an explicit target.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  ...(process.env.DATABASE_URL && { datasource: { url: process.env.DATABASE_URL } }),
});
