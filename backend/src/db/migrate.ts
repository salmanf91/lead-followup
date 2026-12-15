import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './index.js';
import { classifyClosedReason } from '../services/sheetParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function ensureRuntimeSchema() {
  const client = await pool.connect();
  try {
    // Enum alteration must run outside an explicit transaction block in PostgreSQL
    await client.query(`ALTER TYPE tenant_status ADD VALUE IF NOT EXISTS 'ARCHIVED'`).catch(() => {});
    await client.query(`ALTER TYPE tenant_data_mode ADD VALUE IF NOT EXISTS 'MICROSOFT_EXCEL'`).catch(() => {});
    await client.query(`DO $$ BEGIN CREATE TYPE positive_substatus AS ENUM ('INTERESTED', 'CONVERTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`).catch(() => {});
    await client.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS excel_config JSONB DEFAULT '{}'::jsonb`);
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_encrypted TEXT`);
    await client.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS custom_fields JSONB DEFAULT '{}'::jsonb`);
    await client.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS positive_substatus positive_substatus`);
    await client.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS closed_reason VARCHAR(64)`);
    await client.query(`ALTER TABLE leads ALTER COLUMN grade TYPE TEXT`).catch(() => {});
    await client.query(`ALTER TABLE follow_up_notes ALTER COLUMN counselor_tag TYPE TEXT`).catch(() => {});
    await client.query(`UPDATE leads SET positive_substatus = 'INTERESTED' WHERE feedback_status = 'POSITIVE' AND positive_substatus IS NULL`).catch(() => {});

    // Backfill closed_reason from actual notes/remarks for closed leads with missing or legacy enum values
    const closedNullRes = await client
      .query(
        `SELECT l.id, l.feedback_status, l.phone_raw, l.phone_normalized, l.closed_reason,
                COALESCE((SELECT string_agg(fn.note_text, ' | ') FROM follow_up_notes fn WHERE fn.lead_id = l.id), '') AS notes_text
         FROM leads l
         WHERE l.feedback_status IN ('NEGATIVE', 'INVALID_DUPLICATE')
           AND (l.closed_reason IS NULL OR l.closed_reason ~ '^[A-Z_]+$')`
      )
      .catch(() => ({ rows: [] as any[] }));
    for (const row of closedNullRes.rows) {
      const reason = classifyClosedReason(
        row.notes_text || '',
        row.feedback_status,
        Boolean(row.phone_normalized || row.phone_raw)
      );
      if (reason) {
        await client.query(`UPDATE leads SET closed_reason = $1 WHERE id = $2`, [reason, row.id]).catch(() => {});
      }
    }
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
