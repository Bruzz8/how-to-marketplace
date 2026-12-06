import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const DEFINITIONS = [
  { key: 'creator_applications_enabled', titleKey: 'settings.creatorApplications', descriptionKey: 'settings.creatorApplicationsDesc', type: 'boolean', impactKey: 'settings.creatorApplicationsImpact' },
  { key: 'product_requests_enabled', titleKey: 'settings.productRequests', descriptionKey: 'settings.productRequestsDesc', type: 'boolean', impactKey: 'settings.productRequestsImpact' },
  { key: 'support_tickets_enabled', titleKey: 'settings.supportTickets', descriptionKey: 'settings.supportTicketsDesc', type: 'boolean', impactKey: 'settings.supportTicketsImpact' },
  { key: 'storefront_announcement', titleKey: 'settings.storefrontAnnouncement', descriptionKey: 'settings.storefrontAnnouncementDesc', type: 'text', impactKey: 'settings.storefrontAnnouncementImpact' },
];

const CAPABILITIES = [
  ['emailDeliveryConfigured', 'settings.emailCredentials'],
  ['paystackCheckoutConfigured', 'settings.paystackCheckout'],
  ['paystackPayoutRecipientsEnabled', 'settings.paystackRecipientOnboarding'],
  ['paystackPayoutTransfersEnabled', 'settings.paystackTransferApi'],
  ['paystackLivePayoutTransfersEnabled', 'settings.livePayoutTransfers'],
  ['weeklyPayoutSchedulerEnabled', 'settings.weeklyPayoutScheduler'],
];

function settingValue(value) {
  return value === true || value === 'true' || value === '"true"';
}

export default function AdminSettingsPage() {
  const { t } = useLanguage();
  const [settings, setSettings] = useState({});
  const [original, setOriginal] = useState({});
  const [reasons, setReasons] = useState({});
  const [capabilities, setCapabilities] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest('/api/admin/settings');
      const next = {};
      for (const item of result.settings || []) {
        next[item.setting_key] = item.setting_key === 'storefront_announcement'
          ? (typeof item.setting_value === 'string' ? item.setting_value : '')
          : settingValue(item.setting_value);
      }
      setSettings(next);
      setOriginal(next);
      setCapabilities(result.runtimeCapabilities || {});
    } catch (err) {
      setError(err.message || t('settings.loadError'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const changedCount = useMemo(() => DEFINITIONS.filter(item => settings[item.key] !== original[item.key]).length, [settings, original]);

  function update(key, value) {
    setSettings(current => ({ ...current, [key]: value }));
  }

  async function save(item) {
    const value = settings[item.key];
    const reason = String(reasons[item.key] || '').trim();
    if (reason.length < 5) {
      setError(t('settings.reasonRequired') + ' ' + t(item.titleKey).toLowerCase() + '.');
      return;
    }
    if (item.type === 'text' && String(value || '').length > 300) {
      setError(t('settings.announcementLimit'));
      return;
    }
    setSaving(item.key); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/settings/' + item.key, {
        method: 'PATCH',
        body: JSON.stringify({ value, reason }),
      });
      const savedValue = item.type === 'boolean' ? Boolean(result.setting.setting_value) : String(result.setting.setting_value ?? '');
      setSettings(current => ({ ...current, [item.key]: savedValue }));
      setOriginal(current => ({ ...current, [item.key]: savedValue }));
      setReasons(current => ({ ...current, [item.key]: '' }));
      setNotice(t(item.titleKey) + ' ' + t('settings.savedAudit'));
    } catch (err) {
      setError(err.message || t('settings.saveError'));
    } finally {
      setSaving('');
    }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1120, margin: '0 auto', padding: '36px 22px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('settings.adminOverview')}</Link><LanguageSwitcher /></div>
    <header style={{ margin: '22px 0' }}>
      <span style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1, fontSize: 12 }}>{t('settings.eyebrow')}</span>
      <h1 style={{ color: '#10243e', margin: '8px 0' }}>{t('settings.title')}</h1>
      <p style={{ color: '#65748b', lineHeight: 1.7, maxWidth: 760 }}>{t('settings.description')}</p>
    </header>
    {error && <p role="alert" style={{ color: '#9b2525', background: '#fff4f4', padding: 12, borderRadius: 10 }}>{error}</p>}
    {notice && <p role="status" style={{ color: '#17633a', background: '#eefaf2', padding: 12, borderRadius: 10 }}>{notice}</p>}
    {loading ? <p role="status">{t('settings.loading')}</p> : <>
      <section aria-labelledby="operational-settings-heading" style={{ display: 'grid', gap: 16 }}>
        <div><h2 id="operational-settings-heading" style={{ color: '#10243e' }}>{t('settings.operationalControls')}</h2><p style={{ color: '#65748b' }}>{changedCount ? changedCount + ' ' + t('settings.unsavedChanges') : t('settings.allSaved')}</p></div>
        {DEFINITIONS.map(item => {
          const changed = settings[item.key] !== original[item.key];
          return <article key={item.key} style={{ border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, background: '#fff', display: 'grid', gap: 12 }}>
            <div><h3 style={{ margin: '0 0 6px', color: '#10243e' }}>{t(item.titleKey)}</h3><p style={{ margin: 0, color: '#65748b', lineHeight: 1.6 }}>{t(item.descriptionKey)}</p></div>
            {item.type === 'boolean'
              ? <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>
                  <input type="checkbox" checked={Boolean(settings[item.key])} onChange={event => update(item.key, event.target.checked)}/>
                  {settings[item.key] ? t('settings.enabled') : t('settings.disabled')}
                </label>
              : <label style={{ display: 'grid', gap: 6 }}>{t('settings.announcementText')}
                  <textarea rows={3} maxLength={300} value={String(settings[item.key] || '')} onChange={event => update(item.key, event.target.value)} placeholder={t('settings.announcementPlaceholder')}/>
                  <small style={{ color: '#65748b' }}>{String(settings[item.key] || '').length}/300 characters</small>
                </label>}
            <small style={{ color: '#65748b' }}>{t(item.impactKey)}</small>
            <label style={{ display: 'grid', gap: 6 }}>{t('settings.reasonLabel')}
              <input value={reasons[item.key] || ''} onChange={event => setReasons(current => ({ ...current, [item.key]: event.target.value }))} maxLength={1000} minLength={5} placeholder={t('settings.reasonPlaceholder')}/>
            </label>
            <div><button type="button" disabled={!changed || Boolean(saving) || String(reasons[item.key] || '').trim().length < 5} onClick={() => save(item)}>{saving === item.key ? t('settings.saving') : t('settings.save') + ' ' + t(item.titleKey).toLowerCase()}</button></div>
          </article>;
        })}
      </section>
      <section aria-labelledby="runtime-heading" style={{ marginTop: 28, border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, background: '#fff' }}>
        <h2 id="runtime-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('settings.runtimeTitle')}</h2>
        <p style={{ color: '#65748b', lineHeight: 1.6 }}>{t('settings.runtimeDescription')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 12 }}>
          {CAPABILITIES.map(([key, titleKey]) => <div key={key} style={{ border: '1px solid #edf0f5', borderRadius: 12, padding: 14 }}>
            <strong>{t(titleKey)}</strong>
            <p style={{ margin: '6px 0 0', color: capabilities?.[key] ? '#17633a' : '#8a4b12' }} role="status">{capabilities?.[key] ? t('settings.configured') : t('settings.notConfigured')}</p>
          </div>)}
        </div>
        <p style={{ marginBottom: 0, color: '#65748b', fontSize: 13 }}>{t('settings.secretNotice')}</p>
      </section>
      <div style={{ marginTop: 18, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button type="button" onClick={load} disabled={Boolean(saving)}>{t('settings.refresh')}</button>
        <Link to="/admin/legal-documents" style={{ alignSelf: 'center', color: '#2458ae', fontWeight: 700 }}>{t('settings.manageLegal')}</Link>
      </div>
    </>}
  </main>;
}
