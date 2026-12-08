const { Pool, Client } = require('pg');

const databaseUrl = process.env.DATABASE_URL;
const isCloudflareWorker = process.env.CLOUDFLARE_WORKERS === '1';

function createWorkerDatabaseAdapter(connectionString) {
  // Hyperdrive owns the durable connection pool. A fresh pg Client per
  // operation/request avoids sharing TCP sockets between Worker requests.
  return {
    async connect() {
      const client = new Client({ connectionString });
      await client.connect();

      let released = false;
      // Existing route handlers follow pg.Pool's synchronous release() contract.
      // Close the per-operation Hyperdrive client asynchronously and always
      // handle shutdown errors so callers do not leak unhandled rejections.
      client.release = () => {
        if (released) return;
        released = true;
        void client.end().catch(error => {
          console.error('Database client release failed:', error.message);
        });
      };

      return client;
    },

    async query(...args) {
      const client = new Client({ connectionString });
      try {
        await client.connect();
        return await client.query(...args);
      } finally {
        await client.end().catch(error => {
          console.error('Database client close failed:', error.message);
        });
      }
    },

    async end() {
      // Each Worker operation owns and closes its own pg Client.
    },
  };
}

const pool = !databaseUrl
  ? null
  : isCloudflareWorker
    ? createWorkerDatabaseAdapter(databaseUrl)
    : new Pool({
        connectionString: databaseUrl,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      });

async function checkDatabase() {
  if (!pool) {
    throw new Error('DATABASE_URL or the Cloudflare Hyperdrive binding is not configured.');
  }

  const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_timestamp AS server_time
  `);

  return result.rows[0];
}

module.exports = { pool, checkDatabase };