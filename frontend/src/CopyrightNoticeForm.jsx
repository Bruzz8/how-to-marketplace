import { useState } from 'react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function CopyrightNoticeForm({ targetType, targetId }) {
  const [claimantName, setClaimantName] = useState('');
  const [claimantEmail, setClaimantEmail] = useState('');
  const [rightsOwnerName, setRightsOwnerName] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [infringingUrl, setInfringingUrl] = useState('');
  const [goodFaithConfirmed, setGoodFaithConfirmed] = useState(false);
  const [authorityConfirmed, setAuthorityConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/customer-access/reviews/copyright-notices`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimantName, claimantEmail, rightsOwnerName, workDescription, infringingUrl, targetType, targetId, goodFaithConfirmed, authorityConfirmed }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'The copyright notice could not be submitted.');
      setNotice(payload.message || 'Your notice has been received for human review.');
      setClaimantName(''); setClaimantEmail(''); setRightsOwnerName('');
      setWorkDescription(''); setInfringingUrl(''); setGoodFaithConfirmed(false); setAuthorityConfirmed(false);
    } catch (err) { setError(err.message || 'A secure purchase access session is required.'); }
    finally { setBusy(false); }
  }

  return <details style={{ marginTop: 14, borderTop: '1px solid #e6ebf2', paddingTop: 12 }}>
    <summary style={{ cursor: 'pointer', color: '#2458ae', fontWeight: 700 }}>Submit a copyright notice</summary>
    <p style={{ color: '#65748b', fontSize: 13, lineHeight: 1.6 }}>Use this form only if you own the copyright or are authorized to act for the rights owner. Notices are reviewed by a person; submission does not automatically remove content.</p>
    <form onSubmit={submit} style={{ display: 'grid', gap: 9 }}>
      <label htmlFor={'copyright-claimant-' + targetId}>Your full name</label>
      <input id={'copyright-claimant-' + targetId} value={claimantName} onChange={e => setClaimantName(e.target.value)} maxLength={180} required />
      <label htmlFor={'copyright-email-' + targetId}>Contact email</label>
      <input id={'copyright-email-' + targetId} type="email" value={claimantEmail} onChange={e => setClaimantEmail(e.target.value)} maxLength={254} required />
      <label htmlFor={'copyright-owner-' + targetId}>Copyright owner / rights holder</label>
      <input id={'copyright-owner-' + targetId} value={rightsOwnerName} onChange={e => setRightsOwnerName(e.target.value)} maxLength={180} required />
      <label htmlFor={'copyright-work-' + targetId}>Identify and describe the original copyrighted work</label>
      <textarea id={'copyright-work-' + targetId} value={workDescription} onChange={e => setWorkDescription(e.target.value)} minLength={20} maxLength={5000} rows={4} required />
      <label htmlFor={'copyright-url-' + targetId}>Public URL where the allegedly infringing material appears</label>
      <input id={'copyright-url-' + targetId} type="url" value={infringingUrl} onChange={e => setInfringingUrl(e.target.value)} maxLength={2000} placeholder="https://…" required />
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" checked={goodFaithConfirmed} onChange={e => setGoodFaithConfirmed(e.target.checked)} required /> I have a good-faith belief that the reported use is not authorized by the rights owner, its agent or applicable law.</label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" checked={authorityConfirmed} onChange={e => setAuthorityConfirmed(e.target.checked)} required /> I confirm that I am the rights owner or authorized to submit this notice, and that the information is accurate to the best of my knowledge.</label>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="submit" disabled={busy || !goodFaithConfirmed || !authorityConfirmed}>{busy ? 'Submitting notice…' : 'Submit copyright notice'}</button>
    </form>
  </details>;
}
