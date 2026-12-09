require('dotenv').config();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

const MIGRATIONS_DIR = path.resolve(
  __dirname,
  '../../database/migrations'
);

const LOCK_ID = '741852963';

function getMigrations() {
  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(file => /^\d{3}_.+\.sql$/.test(file))
    .sort();

  if (files.length === 0) {
    throw new Error('No migration files were found.');
  }

  const seenVersions = new Set();

  return files.map(filename => {
    const version = filename.slice(0, 3);

    if (seenVersions.has(version)) {
      throw new Error(`Duplicate migration version: ${version}`);
    }
    seenVersions.add(version);

    // Gaps are intentional: a database may already contain migrations
    // from another established migration stream. New migrations must use
    // unused versions and remain lexicographically ordered.
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, filename),
      'utf8'
    );

    const lines = sql.split(/\r?\n/);
    const meaningful = lines
      .map((line, index) => ({ line, index }))
      .filter(item => item.line.trim() !== '');

    const beginCount = lines.filter(
      line => /^BEGIN\s*;$/i.test(line.trim())
    ).length;

    const commitCount = lines.filter(
      line => /^COMMIT\s*;$/i.test(line.trim())
    ).length;

    if (
      beginCount !== 1 ||
      commitCount !== 1 ||
      !/^BEGIN\s*;$/i.test(meaningful[0]?.line.trim() || '') ||
      !/^COMMIT\s*;$/i.test(meaningful.at(-1)?.line.trim() || '')
    ) {
      throw new Error(
        `Invalid transaction boundaries in ${filename}`
      );
    }

    const body = lines.filter(
      line =>
        !/^BEGIN\s*;$/i.test(line.trim()) &&
        !/^COMMIT\s*;$/i.test(line.trim())
    ).join('\n');

    const checksum = crypto
      .createHash('sha256')
      .update(sql)
      .digest('hex');

    return { filename, body, checksum };
  });
}

async function main() {
  const migrations = getMigrations();

  if (process.argv.includes('--check')) {
    console.log('Migration preflight successful.');

    for (const migration of migrations) {
      console.log(`VALID: ${migration.filename}`);
    }

    console.log(`Total validated: ${migrations.length}`);
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
  });

  await client.connect();

  let lockAcquired = false;

  try {
    await client.query(
      'SELECT pg_advisory_lock($1::bigint)',
      [LOCK_ID]
    );

    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version VARCHAR(3) PRIMARY KEY,
        filename TEXT NOT NULL UNIQUE,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    console.log('Migration tracking table ready.');

    for (const migration of migrations) {
      const version = migration.filename.slice(0, 3);

      const existing = await client.query(
        `SELECT checksum
         FROM public.schema_migrations
         WHERE version = $1`,
        [version]
      );

      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum.trim() !== migration.checksum) {
          throw new Error(
            `Checksum mismatch for ${migration.filename}.`
          );
        }

        console.log(`SKIPPED: ${migration.filename} already applied.`);
        continue;
      }

      console.log(`APPLYING: ${migration.filename}`);

      try {
        await client.query('BEGIN');
        await client.query(migration.body);

        await client.query(
          `INSERT INTO public.schema_migrations
           (version, filename, checksum)
           VALUES ($1, $2, $3)`,
          [version, migration.filename, migration.checksum]
        );

        await client.query('COMMIT');

        console.log(`SUCCESS: ${migration.filename}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(
          `${migration.filename} failed: ${error.message}`
        );
      }
    }

    console.log('All migrations completed successfully.');
  } finally {
    if (lockAcquired) {
      await client.query(
        'SELECT pg_advisory_unlock($1::bigint)',
        [LOCK_ID]
      );
    }

    await client.end();
  }
}

main().catch(error => {
  console.error('MIGRATION ERROR:', error.message);
  process.exitCode = 1;
});
