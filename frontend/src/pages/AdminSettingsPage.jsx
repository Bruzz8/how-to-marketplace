import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Save, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';

const CHANNELS = [
  { key: 'social_telegram_url', label: 'Telegram', hint: 'Example: https://t.me/yourchannel' },
  { key: 'social_whatsapp_url', label: 'WhatsApp', hint: 'Paste your WhatsApp channel or business link.' },
  { key: 'social_instagram_url', label: 'Instagram', hint: 'Paste your public Instagram profile URL.' },
  { key: 'social_facebook_url', label: 'Facebook', hint: 'Paste your public Facebook page URL.' },
  { key: 'social_tiktok_url', label: 'TikTok', hint: 'Add this later when your TikTok profile is ready.' },
  { key: 'social_youtube_url', label: 'YouTube', hint: 'Add this later when your YouTube channel is ready.' },
];

export default function AdminSettingsPage() {
  const [values, setValues] = useState({});
  const [drafts, setDrafts] = useState({});
  const [reasons, setReasons] = useState({});
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/admin/settings/social')
      .then(result => {
        if (!active) return;
        const next = result.settings || {};
        setValues(next);
        setDrafts(Object.fromEntries(CHANNELS.map(channel => [channel.key, next[channel.key] || ''])));
        setStatus('ready');
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'Social media settings could not be loaded.');
        setStatus(err.status === 403 ? 'forbidden' : 'error');
      });
    return () => { active = false; };
  }, []);

  async function save(channel) {
    const key = channel.key;
    setError('');
    setNotice('');
    setSaving(key);
    try {
      const result = await apiRequest(`/api/admin/settings/social/${key}`, {
        method: 'PATCH',
        body: JSON.stringify({ value: drafts[key].trim() || null, reason: reasons[key] || '' }),
      });
      setValues(current => ({ ...current, [key]: result.setting.value || '' }));
      setDrafts(current => ({ ...current, [key]: result.setting.value || '' }));
      setReasons(current => ({ ...current, [key]: '' }));
      setNotice(`${channel.label} link saved. The public footer will use the updated link.`);
    } catch (err) {
      setError(err.message || `The ${channel.label} link could not be saved.`);
    } finally {
      setSaving('');
    }
  }

  if (status === 'loading') return <div className="workspace-loading">Loading social media settings…</div>;
  if (status === 'forbidden') return <main className="workspace-message"><ShieldCheck size={32}/><h1>Settings permission required</h1><p>This account does not have permission to manage platform settings.</p><Link to="/admin">Return to admin overview</Link></main>;
  if (status === 'error') return <main className="workspace-message"><h1>Social media settings unavailable</h1><p>{error}</p><Link to="/admin">Return to admin overview</Link></main>;

  return <div className="workspace-shell">
    <aside className="workspace-sidebar">
      <Link className="workspace-brand" to="/"><img src="/brand/how-to-logo.webp" alt="" aria-hidden="true" /><span>HOW TO<span>?</span></span></Link>
      <span className="workspace-kicker">ADMINISTRATION</span>
      <nav><Link to="/admin"><ArrowLeft size={17}/> Admin overview</Link><a className="active" href="#social-settings">Social media</a></nav>
    </aside>
    <main className="workspace-main" id="social-settings">
      <header className="workspace-topbar">
        <div><span className="workspace-kicker">PLATFORM CONFIGURATION</span><h1>Social media links</h1><p>Manage the public channels shown beneath “Talk to our team” in the website footer.</p></div>
        <Link className="button button-secondary" to="/admin">Back to overview</Link>
      </header>
      {error && <p className="workspace-settings-message" role="alert">{error}</p>}
      {notice && <p className="workspace-settings-success" role="status">{notice}</p>}
      <section className="workspace-panel">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">PUBLIC FOOTER</span><h2>Channel destinations</h2></div></div>
        <p className="workspace-settings-intro">All six icons are displayed in the footer. Add a valid HTTPS profile or channel link and save it to make that icon clickable. Leave a link empty to keep its icon visible but inactive. Changes are stored in the database and take effect without a frontend rebuild.</p>
        {CHANNELS.map(channel => <div className="workspace-social-setting" key={channel.key}>
          <div className="workspace-social-setting-heading"><strong>{channel.label}</strong><span>{values[channel.key] ? 'Link configured' : 'No link configured'}</span></div>
          <label htmlFor={channel.key}>Public {channel.label} URL</label>
          <input id={channel.key} type="url" inputMode="url" autoComplete="url" maxLength={2048} placeholder={channel.hint} value={drafts[channel.key] || ''} onChange={event => setDrafts(current => ({ ...current, [channel.key]: event.target.value }))}/>
          <label htmlFor={`${channel.key}-reason`}>Reason for this change</label>
          <input id={`${channel.key}-reason`} type="text" maxLength={1000} placeholder="e.g. Adding the official channel link" value={reasons[channel.key] || ''} onChange={event => setReasons(current => ({ ...current, [channel.key]: event.target.value }))}/>
          <div className="workspace-review-actions">
            <button className="button button-primary" type="button" onClick={() => save(channel)} disabled={Boolean(saving) || (drafts[channel.key] || '') === (values[channel.key] || '')}>
              <Save size={16}/>{saving === channel.key ? 'Saving…' : `Save ${channel.label} link`}
            </button>
            <button className="button button-secondary" type="button" onClick={() => setDrafts(current => ({ ...current, [channel.key]: '' }))} disabled={Boolean(saving) || !(drafts[channel.key] || '')}>Clear link</button>
          </div>
        </div>)}
      </section>
      <p className="workspace-footnote">Every change requires a reason and is recorded in the platform audit log. Only administrators with the platform settings permission can edit these destinations.</p>
    </main>
  </div>;
}
