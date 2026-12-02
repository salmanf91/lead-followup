import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function ensureRuntimeSchema() {
  const client = await pool.connect();
  try {
    // Enum alteration must run outside an explicit transaction block in PostgreSQL
    await client.query(`ALTER TYPE tenant_status ADD VALUE IF NOT EXISTS 'ARCHIVED'`).catch(() => {});
    await client.query(`DO $$ BEGIN CREATE TYPE positive_substatus AS ENUM ('INTERESTED', 'CONVERTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`).catch(() => {});
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_encrypted TEXT`);
    await client.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS custom_fields JSONB DEFAULT '{}'::jsonb`);
    await client.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS positive_substatus positive_substatus`);
    await client.query(`UPDATE leads SET positive_substatus = 'INTERESTED' WHERE feedback_status = 'POSITIVE' AND positive_substatus IS NULL`).catch(() => {});
  } catch (error) {
    console.warn('[Migration] Non-fatal runtime schema check warning:', error);
  } finally {
    client.release();
  }
}

export async function runMigrations() {
  console.log('[Migration] Starting PostgreSQL schema migration...');
  let schemaPath = path.join(__dirname, 'schema.sql');
  if (!fs.existsSync(schemaPath)) {
    schemaPath = path.join(__dirname, '../../src/db/schema.sql');
  }
  const sql = fs.readFileSync(schemaPath, 'utf-8');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('[Migration] Schema migration completed successfully.');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Migration] Migration failed:', error);
    throw error;
  } finally {
    client.release();
  }

  await ensureRuntimeSchema();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
