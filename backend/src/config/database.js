const { Pool } = require('pg');

const databaseUrl = process.env.DATABASE_URL;

const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    })
  : null;

async function checkDatabase() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_timestamp AS server_time
  `);

  return result.rows[0];
}

module.exports = { pool, checkDatabase };
