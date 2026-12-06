import { useEffect, useState } from 'react';

const STORAGE_KEY = 'howto_cookie_consent_v1';
const DEFAULTS = { essential: true, analytics: false, personalization: false, optionalCookies: false };

export default function CookieConsentManager() {
  const [savedChoices, setSavedChoices] = useState(null);
  const [draftChoices, setDraftChoices] = useState(DEFAULTS);
  const [customizing, setCustomizing] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved?.version === '1.0') setSavedChoices({ ...DEFAULTS, ...saved.choices, essential: true });
    } catch { /* malformed preferences are treated as no saved choice */ }
  }, []);

  function save(next) {
    const record = { version: '1.0', choices: { ...DEFAULTS, ...next, essential: true }, updatedAt: new Date().toISOString() };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
      setSavedChoices(record.choices);
      setCustomizing(false);
    } catch {
      // If browser storage is unavailable, optional technologies remain off.
      setSavedChoices(null);
    }
  }

  if (savedChoices && !customizing) return null;

  return <aside role="dialog" aria-label="Privacy and cookie preferences" aria-live="polite" style={{ position: 'fixed', zIndex: 1000, left: 16, right: 16, bottom: 16, maxWidth: 760, margin: '0 auto', padding: 20, borderRadius: 16, border: '1px solid #dce3ed', background: '#fff', boxShadow: '0 12px 44px rgba(16,36,62,.22)', color: '#10243e' }}>
    <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Your privacy choices</h2>
    <p style={{ margin: '0 0 14px', color: '#53647a', lineHeight: 1.6 }}>Essential storage supports security and core site functions. Optional analytics, personalization and similar technologies remain off unless you choose to enable them. You can change your choice at any time.</p>
    {customizing && <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
      <label><input type="checkbox" checked disabled/> Essential storage (always active)</label>
      <label><input type="checkbox" checked={draftChoices.analytics} onChange={event => setDraftChoices(current => ({ ...current, analytics: event.target.checked }))}/> Analytics</label>
      <label><input type="checkbox" checked={draftChoices.personalization} onChange={event => setDraftChoices(current => ({ ...current, personalization: event.target.checked }))}/> Personalization</label>
      <label><input type="checkbox" checked={draftChoices.optionalCookies} onChange={event => setDraftChoices(current => ({ ...current, optionalCookies: event.target.checked }))}/> Optional cookies and similar technologies</label>
    </div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <button type="button" onClick={() => save({ analytics: true, personalization: true, optionalCookies: true })}>Accept optional</button>
      <button type="button" onClick={() => save(DEFAULTS)}>Reject optional</button>
      {customizing
        ? <button type="button" onClick={() => save(draftChoices)}>Save my choices</button>
        : <button type="button" onClick={() => { setDraftChoices(savedChoices || DEFAULTS); setCustomizing(true); }}>Customize</button>}
      <a href="/legal/privacy_policy" style={{ alignSelf: 'center', color: '#2458ae', fontWeight: 700 }}>Privacy policy</a>
    </div>
  </aside>;
}
