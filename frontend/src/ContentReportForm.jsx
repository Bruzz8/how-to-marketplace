import { useState } from 'react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function ContentReportForm({ targetType, targetId, targetLabel = 'content' }) {
  const [reason, setReason] = useState(targetType === 'review' ? 'fake_review' : 'misleading');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const isReview = targetType === 'review';
      const endpoint = isReview
        ? `${API_BASE_URL}/api/customer-access/reviews/reviews/${encodeURIComponent(targetId)}/reports`
        : `${API_BASE_URL}/api/customer-access/reviews/content-reports`;
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isReview ? { reason, details: description } : { targetType, targetId, reason, description }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'Your report could not be submitted.');
      setNotice('Thank you. Your report has been sent to the moderation team.');
      setDescription('');
    } catch (err) {
      setError(err.message || 'Open your secure purchase access link before submitting a report.');
    } finally { setBusy(false); }
  }

  return <details style={{ marginTop: 18, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
    <summary style={{ cursor: 'pointer', color: '#2458ae', fontWeight: 700 }}>Report this {targetLabel}</summary>
    <form onSubmit={submit} style={{ display: 'grid', gap: 9, marginTop: 12 }}>
      <label htmlFor={`report-reason-${targetType}-${targetId}`}>Reason</label>
      <select id={`report-reason-${targetType}-${targetId}`} value={reason} onChange={event => setReason(event.target.value)}>
        {targetType === 'review' ? <><option value="fake_review">Fake review</option><option value="spam">Spam</option><option value="abuse">Abusive content</option><option value="conflict_of_interest">Conflict of interest</option><option value="irrelevant">Irrelevant review</option><option value="other">Other</option></> : <><option value="misleading">Misleading information</option><option value="copyright">Copyright concern</option><option value="unsafe">Unsafe content</option><option value="inappropriate">Inappropriate content</option><option value="spam">Spam</option><option value="fraud">Fraud or impersonation</option><option value="other">Other</option></>}
      </select>
      <label htmlFor={`report-details-${targetType}-${targetId}`}>Explain your concern</label>
      <textarea id={`report-details-${targetType}-${targetId}`} value={description} onChange={event => setDescription(event.target.value)} minLength={10} maxLength={4000} rows={3} required placeholder="Describe what the moderation team should review." />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <small>Reports are reviewed by the platform team. A secure purchase access session is required to submit.</small>
      <button type="submit" disabled={busy || description.trim().length < 10}>{busy ? 'Submitting…' : 'Send report'}</button>
    </form>
  </details>;
}
