import { useEffect, useState } from 'react';
import { LanguageSwitcher, useLanguage } from './lib/LanguageContext';

const STORAGE_KEY = 'howto_cookie_consent_v1';
const DEFAULTS = { essential: true, analytics: false, personalization: false, optionalCookies: false };

export default function CookieConsentManager() {
  const { t } = useLanguage();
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

  return <aside role="dialog" aria-labelledby="cookie-consent-heading" aria-live="polite" style={{ position: 'fixed', zIndex: 1000, left: 16, right: 16, bottom: 16, maxWidth: 760, margin: '0 auto', padding: 20, borderRadius: 16, border: '1px solid #dce3ed', background: '#fff', boxShadow: '0 12px 44px rgba(16,36,62,.22)', color: '#10243e' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><h2 id="cookie-consent-heading" style={{ margin: '0 0 8px', fontSize: 19 }}>{t('cookie.title')}</h2><LanguageSwitcher /></div>
    <p style={{ margin: '0 0 14px', color: '#53647a', lineHeight: 1.6 }}>{t('cookie.description')}</p>
    {customizing && <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
      <label><input type="checkbox" checked disabled/>{t('cookie.essential')}</label>
      <label><input type="checkbox" checked={draftChoices.analytics} onChange={event => setDraftChoices(current => ({ ...current, analytics: event.target.checked }))}/>{t('cookie.analytics')}</label>
      <label><input type="checkbox" checked={draftChoices.personalization} onChange={event => setDraftChoices(current => ({ ...current, personalization: event.target.checked }))}/>{t('cookie.personalization')}</label>
      <label><input type="checkbox" checked={draftChoices.optionalCookies} onChange={event => setDraftChoices(current => ({ ...current, optionalCookies: event.target.checked }))}/>{t('cookie.optionalCookies')}</label>
    </div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <button type="button" onClick={() => save({ analytics: true, personalization: true, optionalCookies: true })}>{t('cookie.acceptOptional')}</button>
      <button type="button" onClick={() => save(DEFAULTS)}>{t('cookie.rejectOptional')}</button>
      {customizing
        ? <button type="button" onClick={() => save(draftChoices)}>{t('cookie.saveChoices')}</button>
        : <button type="button" onClick={() => { setDraftChoices(savedChoices || DEFAULTS); setCustomizing(true); }}>{t('cookie.customize')}</button>}
      <a href="/legal/privacy_policy" style={{ alignSelf: 'center', color: '#2458ae', fontWeight: 700 }}>{t('cookie.privacyPolicy')}</a>
    </div>
  </aside>;
}
