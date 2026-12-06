function payoutError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function positiveInteger(value, fallback, maximum) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) throw payoutError(400, `Choose a valid value between 1 and ${maximum}.`);
  return parsed;
}

async function getCreatorPayoutStatement(database, creatorId, options = {}) {
  if (!database || typeof database.query !== 'function') throw payoutError(503, 'Payout statement storage is unavailable.');
  if (typeof creatorId !== 'string' || !/^[0-9a-f-]{36}$/i.test(creatorId)) throw payoutError(400, 'A valid creator profile is required.');
  const page = positiveInteger(options.page, 1, 1000000);
  const pageSize = positiveInteger(options.pageSize, 20, 100);
  const offset = (page - 1) * pageSize;
  const [history, count, statements] = await Promise.all([
    database.query(
      `SELECT p.id, p.payout_reference, p.request_type, p.currency_code,
              p.amount_minor::text AS amount_minor, p.status, p.payout_batch_id,
              p.requested_at, p.processed_at, p.created_at,
              lt.transaction_reference AS reservation_transaction_reference,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                  'id', pa.id, 'provider', pa.provider, 'provider_reference', pa.provider_reference,
                  'attempt_number', pa.attempt_number, 'status', pa.status,
                  'failure_reason', pa.failure_reason, 'attempted_at', pa.attempted_at,
                  'completed_at', pa.completed_at
                ) ORDER BY pa.attempt_number DESC)
                FROM payout_attempts pa WHERE pa.payout_id = p.id
              ), '[]'::jsonb) AS attempts
       FROM payouts p
       LEFT JOIN ledger_transactions lt ON lt.id = p.ledger_transaction_id
       WHERE p.creator_id = $1
       ORDER BY p.requested_at DESC, p.id DESC
       LIMIT $2 OFFSET $3`,
      [creatorId, pageSize, offset]
    ),
    database.query('SELECT COUNT(*)::int AS total FROM payouts WHERE creator_id = $1', [creatorId]),
    database.query(
      `SELECT currency_code, COUNT(*)::int AS payout_count,
              COALESCE(SUM(amount_minor), 0)::text AS total_requested_minor,
              COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid'), 0)::text AS paid_minor,
              COALESCE(SUM(amount_minor) FILTER (WHERE status IN ('requested', 'approved', 'queued', 'processing')), 0)::text AS in_progress_minor,
              COALESCE(SUM(amount_minor) FILTER (WHERE status = 'failed'), 0)::text AS failed_held_minor,
              COALESCE(SUM(amount_minor) FILTER (WHERE status = 'cancelled'), 0)::text AS cancelled_minor
       FROM payouts WHERE creator_id = $1
       GROUP BY currency_code ORDER BY currency_code`,
      [creatorId]
    ),
  ]);
  const total = Number(count.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    history: history.rows,
    statements: statements.rows,
    pagination: { page, pageSize, total, totalPages, hasMore: page < totalPages },
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { getCreatorPayoutStatement };
