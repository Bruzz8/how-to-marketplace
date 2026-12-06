import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

export default function AdminJobsPage() {
  const [data, setData] = useState({ jobs: [], recentRuns: [], alerts: [], queues: [], retryable: [] });
  const [retryReason, setRetryReason] = useState('');
  const [alertNotes, setAlertNotes] = useState({});
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const result = await apiRequest('/api/admin/jobs');
    setData({ jobs: result.jobs || [], recentRuns: result.recentRuns || [], alerts: result.alerts || [], queues: result.queues || [], retryable: result.retryable || [] });
  }

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    apiRequest('/api/admin/jobs')
      .then(result => { if (active) setData({ jobs: result.jobs || [], recentRuns: result.recentRuns || [], alerts: result.alerts || [], queues: result.queues || [], retryable: result.retryable || [] }); })
      .catch(err => { if (active) setError(err.message || 'Worker monitoring could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function retry(record) {
    if (retryReason.trim().length < 5) { setError('Provide a retry reason of at least 5 characters.'); return; }
    setBusy(record.id); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/jobs/' + record.job_key + '/retry/' + record.id, {
        method: 'POST', body: JSON.stringify({ reason: retryReason }),
      });
      setNotice(result.message || 'Failed record requeued.');
      await load();
    } catch (err) { setError(err.message || 'The job record could not be requeued.'); }
    finally { setBusy(''); }
  }

  async function acknowledge(alert) {
    const note = String(alertNotes[alert.id] || '').trim();
    if (note.length < 5) { setError('Provide an acknowledgement note of at least 5 characters.'); return; }
    setBusy(alert.id); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/jobs/alerts/' + alert.id + '/acknowledge', {
        method: 'POST', body: JSON.stringify({ note }),
      });
      setNotice('Worker alert acknowledged.');
      await load();
    } catch (err) { setError(err.message || 'Alert acknowledgement failed.'); }
    finally { setBusy(''); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Background jobs and worker health</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>Monitor email outboxes, Paystack webhook processing and the optional weekly payout scheduler. Temporary email failures use bounded retries; Resend delivery events record delayed, delivered, bounced and complaint outcomes. Bounces, complaints and suppressions are terminal and require recipient review before any separate recovery. Failed email/webhook records can be manually requeued with an audited reason. Payout transfers are never automatically retried from this screen.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Loading worker status…</p>}
    <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,240px),1fr))', gap: 12 }}>
      {data.jobs.map(job => <article key={job.job_key} style={{ border: '1px solid #e6ebf2', borderRadius: 14, padding: 16 }}>
        <strong style={{ color: '#10243e' }}>{job.display_name}</strong>
        <p style={{ margin: '8px 0' }}>{job.health_state || job.status} · {job.enabled ? 'Enabled' : 'Disabled'}</p>
        <small style={{ display: 'block', color: '#65748b' }}>Last heartbeat: {job.last_heartbeat_at ? new Date(job.last_heartbeat_at).toLocaleString() : 'No recorded run'}</small>
        <small style={{ display: 'block', color: '#65748b' }}>Consecutive failures: {job.consecutive_failures}</small>
        {job.last_error && <p role="alert" style={{ color: '#9b2525' }}>{job.last_error}</p>}
      </article>)}
    </section>
    <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Queue health</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,200px),1fr))', gap: 10 }}>
        {data.queues.map(row => <article key={row.queue + row.status} style={{ background: '#f7f9fc', padding: 12, borderRadius: 10 }}>
          <strong>{row.queue.replaceAll('_', ' ')}</strong><p>{row.status}: {row.count}</p>
        </article>)}
      </div>
    </section>
    <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Open worker alerts</h2>
      {data.alerts.length ? data.alerts.map(alert => <article key={alert.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
        <strong>{alert.severity.toUpperCase()} · {alert.job_key}</strong><p>{alert.message}</p><small>{new Date(alert.created_at).toLocaleString()} · {alert.status}</small>
        {alert.status === 'open' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <input aria-label="Alert acknowledgement note" value={alertNotes[alert.id] || ''} onChange={e => setAlertNotes(current => ({ ...current, [alert.id]: e.target.value }))} placeholder="Acknowledgement note"/>
          <button type="button" disabled={Boolean(busy)} onClick={() => acknowledge(alert)}>Acknowledge</button>
        </div>}
      </article>) : <p>No open worker alerts.</p>}
    </section>
    <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Failed records eligible for manual retry</h2>
      <label htmlFor="worker-retry-reason">Reason for retry</label>
      <textarea id="worker-retry-reason" rows={2} maxLength={1000} value={retryReason} onChange={e => setRetryReason(e.target.value)} placeholder="Why is this record safe to retry?"/>
      {data.retryable.length ? data.retryable.map(record => <article key={record.job_key + record.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
        <strong>{record.job_key} · {record.status}</strong><small style={{ display: 'block', color: '#65748b' }}>{record.id} · attempt {record.attempts} · {new Date(record.updated_at).toLocaleString()}</small>
        {record.last_error && <p role="alert">{record.last_error}</p>}
        <button type="button" disabled={Boolean(busy) || retryReason.trim().length < 5} onClick={() => retry(record)}>Requeue this record</button>
      </article>) : <p>No failed or dead records are currently eligible for manual retry.</p>}
    </section>
    <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Recent worker runs</h2>
      {data.recentRuns.length ? <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 650, borderCollapse: 'collapse' }}>
        <thead><tr><th align="left">Job</th><th align="left">Status</th><th align="right">Claimed</th><th align="right">Succeeded</th><th align="right">Failed</th><th align="left">Started</th><th align="right">Duration</th></tr></thead>
        <tbody>{data.recentRuns.map(run => <tr key={run.id} style={{ borderTop: '1px solid #e6ebf2' }}>
          <td style={{ padding: 9 }}>{run.job_key}</td><td>{run.status}</td><td align="right">{run.claimed_count}</td><td align="right">{run.succeeded_count}</td><td align="right">{run.failed_count}</td><td>{new Date(run.started_at).toLocaleString()}</td><td align="right">{run.duration_ms ?? '—'} ms</td>
        </tr>)}</tbody>
      </table></div> : <p>No monitored worker runs have been recorded yet.</p>}
    </section>
  </main>;
}
