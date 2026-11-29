import { applySchemaMigrations, closeDefaultDb, createDatabaseClient } from './index.js';

async function main(): Promise<void> {
  const dbUrl =
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_dev';
  const { pool, db } = createDatabaseClient(dbUrl);
  try {
    await applySchemaMigrations(db);
    console.log('Migrations applied successfully.');
  } finally {
    await pool.end();
    await closeDefaultDb();
  }
}

main().catch((err: unknown) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
