import 'dotenv/config';
import { Pool } from 'pg';
import { hashPassword } from '../src/lib/password';

const apply = process.argv.includes('--apply');

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }

  const pool = new Pool({ connectionString });
  try {
    const { rows } = await pool.query<{ id: string; password: string }>(
      `SELECT id, password FROM "User" WHERE password IS NOT NULL AND password NOT LIKE 'scrypt$%'`
    );

    console.log(`Legacy (non-scrypt) passwords found: ${rows.length}`);

    if (rows.length === 0 || !apply) {
      if (rows.length > 0 && !apply) {
        console.log('Dry-run mode. Re-run with --apply to hash legacy passwords.');
      }
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let updated = 0;
      for (const row of rows) {
        const hashed = await hashPassword(row.password);
        const result = await client.query(
          `UPDATE "User" SET password = $1, "updatedAt" = NOW() WHERE id = $2 AND password = $3`,
          [hashed, row.id, row.password]
        );
        updated += result.rowCount ?? 0;
      }
      await client.query('COMMIT');
      console.log(`Migrated ${updated} password(s) to scrypt.`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
