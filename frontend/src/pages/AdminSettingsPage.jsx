import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const DEFINITIONS = [
  { key: 'creator_applications_enabled', title: 'Creator applications', description: 'Allow new creator applications and onboarding.', type: 'boolean', impact: 'When disabled, new creator applications must be blocked at the server boundary.' },
  { key: 'product_requests_enabled', title: 'Customer product requests', description: 'Allow verified customers to submit and support tutorial and e-book requests.', type: 'boolean', impact: 'When disabled, new customer requests must be blocked; existing requests remain available to administrators.' },
  { key: 'support_tickets_enabled', title: 'Customer support tickets', description: 'Allow verified customers to create and reply to support tickets.', type: 'boolean', impact: 'When disabled, new tickets and replies must be blocked without deleting existing conversations.' },
  { key: 'storefront_announcement', title: 'Storefront announcement', description: 'Optional public announcement displayed on the storefront. Leave empty to hide it.', type: 'text', impact: 'Keep the message factual, concise and suitable for a global audience.' },
];

const CAPABILITIES = [
  ['emailDeliveryConfigured', 'Transactional email credentials'],
  ['paystackCheckoutConfigured', 'Paystack checkout credentials'],
  ['paystackPayoutRecipientsEnabled', 'Paystack payout recipient onboarding'],
  ['paystackPayoutTransfersEnabled', 'Paystack transfer API'],
  ['paystackLivePayoutTransfersEnabled', 'Live payout transfers'],
  ['weeklyPayoutSchedulerEnabled', 'Weekly payout scheduler'],
];

function settingValue(value) {
  return value === true || value === 'true' || value === '"true"';
}

export default function AdminSettingsPage() {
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
      setError(err.message || 'Platform settings could not be loaded.');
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
      setError('Add a reason of at least 5 characters before saving ' + item.title.toLowerCase() + '.');
      return;
    }
    if (item.type === 'text' && String(value || '').length > 300) {
      setError('The storefront announcement must not exceed 300 characters.');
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
      setNotice(item.title + ' saved. The change was recorded in the admin audit log.');
    } catch (err) {
      setError(err.message || item.title + ' could not be saved.');
    } finally {
      setSaving('');
    }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1120, margin: '0 auto', padding: '36px 22px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <header style={{ margin: '22px 0' }}>
      <span style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1, fontSize: 12 }}>PLATFORM GOVERNANCE</span>
      <h1 style={{ color: '#10243e', margin: '8px 0' }}>Platform settings</h1>
      <p style={{ color: '#65748b', lineHeight: 1.7, maxWidth: 760 }}>Manage approved operational switches and the public storefront announcement. Every change requires a reason and is written to the immutable audit log.</p>
    </header>
    {error && <p role="alert" style={{ color: '#9b2525', background: '#fff4f4', padding: 12, borderRadius: 10 }}>{error}</p>}
    {notice && <p role="status" style={{ color: '#17633a', background: '#eefaf2', padding: 12, borderRadius: 10 }}>{notice}</p>}
    {loading ? <p role="status">Loading platform settings…</p> : <>
      <section aria-labelledby="operational-settings-heading" style={{ display: 'grid', gap: 16 }}>
        <div><h2 id="operational-settings-heading" style={{ color: '#10243e' }}>Operational controls</h2><p style={{ color: '#65748b' }}>{changedCount ? changedCount + ' unsaved change(s)' : 'All displayed values match the saved configuration.'}</p></div>
        {DEFINITIONS.map(item => {
          const changed = settings[item.key] !== original[item.key];
          return <article key={item.key} style={{ border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, background: '#fff', display: 'grid', gap: 12 }}>
            <div><h3 style={{ margin: '0 0 6px', color: '#10243e' }}>{item.title}</h3><p style={{ margin: 0, color: '#65748b', lineHeight: 1.6 }}>{item.description}</p></div>
            {item.type === 'boolean'
              ? <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>
                  <input type="checkbox" checked={Boolean(settings[item.key])} onChange={event => update(item.key, event.target.checked)}/>
                  {settings[item.key] ? 'Enabled' : 'Disabled'}
                </label>
              : <label style={{ display: 'grid', gap: 6 }}>Announcement text
                  <textarea rows={3} maxLength={300} value={String(settings[item.key] || '')} onChange={event => update(item.key, event.target.value)} placeholder="Write an optional storefront announcement."/>
                  <small style={{ color: '#65748b' }}>{String(settings[item.key] || '').length}/300 characters</small>
                </label>}
            <small style={{ color: '#65748b' }}>{item.impact}</small>
            <label style={{ display: 'grid', gap: 6 }}>Reason for this change
              <input value={reasons[item.key] || ''} onChange={event => setReasons(current => ({ ...current, [item.key]: event.target.value }))} maxLength={1000} minLength={5} placeholder="Explain why this setting is changing."/>
            </label>
            <div><button type="button" disabled={!changed || Boolean(saving) || String(reasons[item.key] || '').trim().length < 5} onClick={() => save(item)}>{saving === item.key ? 'Saving…' : 'Save ' + item.title.toLowerCase()}</button></div>
          </article>;
        })}
      </section>
      <section aria-labelledby="runtime-heading" style={{ marginTop: 28, border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, background: '#fff' }}>
        <h2 id="runtime-heading" style={{ color: '#10243e', marginTop: 0 }}>Runtime and provider readiness</h2>
        <p style={{ color: '#65748b', lineHeight: 1.6 }}>These are read-only indicators from server configuration. Secret keys are never displayed or editable in this screen. Enabling live money movement requires separate owner approval, provider eligibility and successful end-to-end verification.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 12 }}>
          {CAPABILITIES.map(([key, title]) => <div key={key} style={{ border: '1px solid #edf0f5', borderRadius: 12, padding: 14 }}>
            <strong>{title}</strong>
            <p style={{ margin: '6px 0 0', color: capabilities?.[key] ? '#17633a' : '#8a4b12' }} role="status">{capabilities?.[key] ? 'Configured / enabled' : 'Not configured / disabled'}</p>
          </div>)}
        </div>
        <p style={{ marginBottom: 0, color: '#65748b', fontSize: 13 }}>To change provider credentials or production execution gates, use the deployment secret manager and approved release procedure. Never paste secrets into this dashboard.</p>
      </section>
      <div style={{ marginTop: 18, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button type="button" onClick={load} disabled={Boolean(saving)}>Refresh saved settings</button>
        <Link to="/admin/legal-documents" style={{ alignSelf: 'center', color: '#2458ae', fontWeight: 700 }}>Manage legal documents</Link>
      </div>
    </>}
  </main>;
}
