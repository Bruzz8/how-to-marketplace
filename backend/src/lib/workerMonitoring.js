const crypto = require('node:crypto');

async function runMonitoredCycle(database, jobKey, task) {
  if (!database) return null;
  const runReference = crypto.randomUUID();
  const started = Date.now();
  const inserted = await database.query(
    `INSERT INTO worker_job_runs (id, job_key, status, started_at)
     VALUES ($1, $2, 'running', NOW()) RETURNING id`,
    [runReference, jobKey]
  );
  await database.query(
    `UPDATE worker_jobs SET status = 'running', last_started_at = NOW(),
       last_heartbeat_at = NOW(), updated_at = NOW()
     WHERE job_key = $1`,
    [jobKey]
  );
  try {
    const summary = await task() || {};
    const claimed = Math.max(0, Number(summary.claimed || summary.checked || 0));
    const succeeded = Math.max(0, Number(summary.succeeded || summary.verified || summary.fulfilled || summary.processed || 0));
    const failed = Math.max(0, Number(summary.failed || 0));
    const status = failed > 0 ? 'partial_failure' : 'succeeded';
    const duration = Date.now() - started;
    await database.query(
      `UPDATE worker_job_runs SET status = $2, finished_at = NOW(), duration_ms = $3,
         claimed_count = $4, succeeded_count = $5, failed_count = $6, metadata = $7::jsonb
       WHERE id = $1`,
      [inserted.rows[0].id, status, duration, claimed, succeeded, failed, JSON.stringify(summary)]
    );
    const updated = await database.query(
      `UPDATE worker_jobs SET status = $2, last_heartbeat_at = NOW(), last_finished_at = NOW(),
         last_succeeded_at = CASE WHEN $2 = 'succeeded' THEN NOW() ELSE last_succeeded_at END,
         last_failed_at = CASE WHEN $2 = 'partial_failure' THEN NOW() ELSE last_failed_at END,
         consecutive_failures = CASE WHEN $2 = 'succeeded' THEN 0 ELSE consecutive_failures + 1 END,
         last_error = CASE WHEN $2 = 'succeeded' THEN NULL ELSE $3 END,
         updated_at = NOW()
       WHERE job_key = $1 RETURNING consecutive_failures`,
      [jobKey, status, failed > 0 ? (summary.lastError || 'One or more background jobs failed.') : null]
    );
    if (failed > 0 || Number(updated.rows[0]?.consecutive_failures || 0) >= 3) {
      await database.query(
        `INSERT INTO worker_job_alerts (job_key, severity, message)
         VALUES ($1, $2, $3)
         ON CONFLICT (job_key) WHERE status = 'open' DO NOTHING`,
        [jobKey, Number(updated.rows[0]?.consecutive_failures || 0) >= 3 ? 'critical' : 'warning',
          summary.lastError || `${failed} background task(s) failed in the latest worker cycle.`]
      );
    }
    return summary;
  } catch (error) {
    const duration = Date.now() - started;
    await database.query(
      `UPDATE worker_job_runs SET status = 'failed', finished_at = NOW(), duration_ms = $2,
         failed_count = 1, error_message = $3
       WHERE id = $1`,
      [inserted.rows[0].id, duration, String(error.message || 'Worker cycle failed').slice(0, 2000)]
    );
    const updated = await database.query(
      `UPDATE worker_jobs SET status = 'failed', last_heartbeat_at = NOW(),
         last_finished_at = NOW(), last_failed_at = NOW(),
         consecutive_failures = consecutive_failures + 1,
         last_error = $2, updated_at = NOW()
       WHERE job_key = $1 RETURNING consecutive_failures`,
      [jobKey, String(error.message || 'Worker cycle failed').slice(0, 2000)]
    );
    await database.query(
      `INSERT INTO worker_job_alerts (job_key, severity, message)
       VALUES ($1, $2, $3)
       ON CONFLICT (job_key) WHERE status = 'open' DO NOTHING`,
      [jobKey, Number(updated.rows[0]?.consecutive_failures || 0) >= 3 ? 'critical' : 'warning',
        String(error.message || 'Worker cycle failed').slice(0, 2000)]
    );
    throw error;
  }
}

async function setWorkerEnabled(database, jobKey, enabled) {
  if (!database) return;
  await database.query(
    `UPDATE worker_jobs SET enabled = $2, status = CASE WHEN $2 = FALSE AND status = 'running' THEN 'idle' ELSE status END, updated_at = NOW() WHERE job_key = $1`,
    [jobKey, Boolean(enabled)]
  );
}

module.exports = { runMonitoredCycle, setWorkerEnabled };
