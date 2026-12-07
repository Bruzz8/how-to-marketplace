import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Bell, BookOpen, CircleDollarSign, Clock3, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';
import { authClient } from '../lib/auth';
import { formatMinorAmount, parseMajorToMinor } from '../lib/money';

const label = (value, t) => {
  const key = 'creatorDash.status.' + String(value || '');
  const translated = t(key);
  return translated === key ? String(value || '').replaceAll('_', ' ').replace(/\\b\\w/g, c => c.toUpperCase()) : translated;
};
const createIdempotencyKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const isPositiveMinor = value => { try { return BigInt(value || 0) > 0n; } catch { return false; } };

export default function CreatorDashboard() {
  const { t, locale, timezone } = useLanguage();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [languageOptions, setLanguageOptions] = useState([]);
  const [profileForm, setProfileForm] = useState({ publicName: '', biography: '', countryCode: '', preferredLanguage: 'en', timezone: '' });
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [withdrawalCurrency, setWithdrawalCurrency] = useState('');
  const [withdrawalBusy, setWithdrawalBusy] = useState(false);
  const [withdrawalNotice, setWithdrawalNotice] = useState('');
  const [withdrawalError, setWithdrawalError] = useState('');
  const [withdrawalIdempotencyKey, setWithdrawalIdempotencyKey] = useState(createIdempotencyKey);
  const [payoutProviders, setPayoutProviders] = useState([]);
  const [payoutDestination, setPayoutDestination] = useState(null);
  const [payoutDestinationForm, setPayoutDestinationForm] = useState({ accountHolderName: '', phoneNumber: '', providerCode: 'MPESA', confirmOwnership: false });
  const [payoutDestinationBusy, setPayoutDestinationBusy] = useState(false);
  const [payoutDestinationNotice, setPayoutDestinationNotice] = useState('');
  const [payoutDestinationError, setPayoutDestinationError] = useState('');
  const [payoutSetupOpen, setPayoutSetupOpen] = useState(false);
  const [payoutStatement, setPayoutStatement] = useState(null);
  const [payoutStatementError, setPayoutStatementError] = useState('');
  const [payoutPage, setPayoutPage] = useState(1);
  const [productReviews, setProductReviews] = useState([]);
  const [reviewResponses, setReviewResponses] = useState({});
  const [reviewBusy, setReviewBusy] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');
  const [reviewError, setReviewError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/catalogue/languages').then(result => { if (active) setLanguageOptions(result.languages || []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setRefreshing(true);
    Promise.all([
      apiRequest('/api/creators/dashboard'),
      apiRequest(`/api/creators/payouts/statement?page=${payoutPage}&pageSize=20`)
        .catch(err => ({ statementError: err.message || 'Payout statement could not be loaded.' })),
      apiRequest('/api/reviews/creator/products').catch(err => ({ reviewError: err.message || 'Product reviews could not be loaded.' })),
    ]).then(([result, statement, reviews]) => {
      if (!active) return;
      setData(result);
      setProfileForm({ publicName: result.creator.public_name || '', biography: result.creator.biography || '', countryCode: result.creator.country_code || '', preferredLanguage: result.creator.preferred_language || 'en', timezone: result.creator.timezone || '' });
      const available = (result.metrics?.balances || []).find(row => row.account_purpose === 'creator_available' && isPositiveMinor(row.balance_minor));
      setWithdrawalCurrency(current => current || available?.currency_code || '');
      setProductReviews(Array.isArray(reviews.reviews) ? reviews.reviews : []);
      if (reviews.reviewError) setReviewError(reviews.reviewError);
      else setReviewError('');
      if (statement.statementError) setPayoutStatementError(statement.statementError);
      else { setPayoutStatement(statement); setPayoutStatementError(''); }
      setStatus('ready');
    }).catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } })
      .finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [refreshKey, payoutPage]);

  async function submitReviewResponse(event, review) {
    event.preventDefault();
    const response = String(reviewResponses[review.review_id] || '').trim();
    setReviewBusy(review.review_id);
    setReviewError('');
    setReviewNotice('');
    try {
      const result = await apiRequest(`/api/reviews/products/${review.product_id}/reviews/${review.review_id}/response`, {
        method: 'POST',
        body: JSON.stringify({ response }),
      });
      setProductReviews(current => current.map(item => item.review_id === review.review_id
        ? { ...item, creator_response: result.review.creator_response, creator_responded_at: result.review.creator_responded_at }
        : item));
      setReviewNotice(t('creatorDashboard.reviewResponsePublished'));
    } catch (err) {
      setReviewError(err.message || t('creatorDashboard.reviewResponseError'));
    } finally { setReviewBusy(''); }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setProfileBusy(true); setError(''); setProfileNotice('');
    try {
      const result = await apiRequest('/api/creators/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      setData(current => ({ ...current, creator: { ...current.creator, ...result.creator } }));
      setProfileNotice(t('creatorDashboard.profileUpdated'));
    } catch (err) { setError(err.message || t('creatorDashboard.profileUpdateError')); }
    finally { setProfileBusy(false); }
  }


  async function requestEarlyWithdrawal(event) {
    event.preventDefault();
    setWithdrawalBusy(true);
    setWithdrawalError('');
    setWithdrawalNotice('');
    const amountMinor = parseMajorToMinor(withdrawalAmount, withdrawalCurrency);
    if (!amountMinor || BigInt(amountMinor) <= 0n) {
      setWithdrawalError(t('creatorDashboard.withdrawalAmountInvalid'));
      setWithdrawalBusy(false);
      return;
    }
    try {
      const result = await apiRequest('/api/creators/payouts/early-withdrawal', {
        method: 'POST',
        headers: { 'Idempotency-Key': withdrawalIdempotencyKey },
        body: JSON.stringify({ amountMinor, currencyCode: withdrawalCurrency }),
      });
      setWithdrawalNotice(result.message || t('creatorDashboard.withdrawalRecorded'));
      setWithdrawalAmount('');
      setWithdrawalIdempotencyKey(createIdempotencyKey());
      setPayoutPage(1);
      setRefreshKey(value => value + 1);
    } catch (err) {
      setWithdrawalError(err.message || t('creatorDashboard.withdrawalSubmitError'));
    } finally {
      setWithdrawalBusy(false);
    }
  }

  async function openPayoutSetup() {
    setPayoutDestinationBusy(true);
    setPayoutDestinationError('');
    setPayoutDestinationNotice('');
    try {
      const [options, current] = await Promise.all([
        apiRequest('/api/creators/payout-destinations/options'),
        apiRequest('/api/creators/payout-destinations'),
      ]);
      setPayoutProviders(options.providers || []);
      setPayoutDestination(current.destination || null);
      setPayoutDestinationForm(value => ({ ...value, providerCode: options.providers?.some(item => item.code === value.providerCode) ? value.providerCode : options.providers?.[0]?.code || '' }));
      setPayoutSetupOpen(true);
    } catch (err) {
      setPayoutDestinationError(err.message || 'Payout destination setup is not available yet.');
      setPayoutSetupOpen(true);
    } finally {
      setPayoutDestinationBusy(false);
    }
  }

  async function savePayoutDestination(event) {
    event.preventDefault();
    setPayoutDestinationBusy(true);
    setPayoutDestinationError('');
    setPayoutDestinationNotice('');
    try {
      const result = await apiRequest('/api/creators/payout-destinations/mobile-money', {
        method: 'PUT',
        body: JSON.stringify(payoutDestinationForm),
      });
      setPayoutDestination(result.destination);
      setPayoutDestinationForm(value => ({ ...value, phoneNumber: '', confirmOwnership: false }));
      setPayoutDestinationNotice('Your Paystack payout destination has been registered.');
    } catch (err) {
      setPayoutDestinationError(err.message || 'Your payout destination could not be saved.');
    } finally {
      setPayoutDestinationBusy(false);
    }
  }

  async function removePayoutDestination() {
    setPayoutDestinationBusy(true);
    setPayoutDestinationError('');
    setPayoutDestinationNotice('');
    try {
      await apiRequest('/api/creators/payout-destinations', { method: 'DELETE' });
      setPayoutDestination(null);
      setPayoutDestinationNotice('Your payout destination has been deactivated.');
    } catch (err) {
      setPayoutDestinationError(err.message || 'Your payout destination could not be removed.');
    } finally {
      setPayoutDestinationBusy(false);
    }
  }

  async function signOut() {
    await authClient?.signOut();
    window.location.assign('/');
  }

  if (status === 'loading') return <main id="main-content" tabIndex="-1" className="workspace-loading">{t('creatorDashboard.preparing')}</main>;
  if (status === 'forbidden') return <main id="main-content" tabIndex="-1" className="workspace-message"><ShieldCheck size={32}/><h1>{t('creatorDashboard.accessRequired')}</h1><p>{t('creatorDashboard.accessDescription')}</p><Link to="/creator/onboarding">{t('creatorDashboard.apply')}</Link></main>;
  if (status === 'error') return <main id="main-content" tabIndex="-1" className="workspace-message"><h1>{t('creatorDashboard.unavailable')}</h1><p>{error}</p><button className="button button-primary" onClick={() => window.location.reload()}>{t('creatorDashboard.tryAgain')}</button></main>;

  const creator = data.creator;
  if (creator.status !== 'approved') {
    const pending = creator.status === 'pending';
    const rejected = creator.status === 'rejected';
    const title = pending ? 'Your creator application is awaiting approval' : rejected ? 'Your creator application was not approved' : 'Creator workspace access is unavailable';
    const message = pending
      ? 'Our administration team must approve your creator application before you can access Creator Studio. You will be able to create products, configure pricing and publish to the public catalogue after approval.'
      : rejected
        ? (creator.rejection_reason || 'Please review the application decision. If resubmission is available, you can update your application.')
        : creator.status === 'suspended'
          ? (creator.suspension_reason || 'Your creator access has been suspended. Please contact platform support.')
          : 'An approved creator account is required to use Creator Studio.';
    return <main id="main-content" tabIndex="-1" className="workspace-message">
      <ShieldCheck size={36}/>
      <span className={'workspace-status status-' + creator.status}>{label(creator.status, t)}</span>
      <h1>{title}</h1>
      <p>{message}</p>
      {rejected && <Link to="/creator/onboarding">Review or resubmit application</Link>}
      <button className="button button-secondary" type="button" onClick={signOut}>Sign out</button>
    </main>;
  }
  const metrics = data.metrics || {};
  const availableBalances = (metrics.balances || []).filter(row => row.account_purpose === 'creator_available' && isPositiveMinor(row.balance_minor));
  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/">HOW TO<span>?</span></Link><span className="workspace-kicker">{t('workspace.creatorStudio')}</span><nav aria-label={t('creatorDash.workspaceNavigation')}><LanguageSwitcher/><Link to="/notifications"><Bell size={17}/> {t('nav.notifications')}</Link><a className="active" href="#overview"><Activity size={17}/> {t('workspace.overview')}</a><a href="#products"><BookOpen size={17}/> {t('workspace.myTutorials')}</a><a href="#earnings"><CircleDollarSign size={17}/> {t('workspace.earnings')}</a><a href="#payouts"><Clock3 size={17}/> {t('workspace.payoutHistory')}</a></nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> {t('workspace.signOut')}</button></aside>
    <main className="workspace-main" id="main-content" tabIndex="-1">
      <header className="workspace-topbar" id="overview"><div><span className="workspace-kicker">{t('workspace.creatorStudio')}</span><h1>{t('workspace.welcome')}, {creator.public_name}</h1><p>{t('workspace.creatorSubtitle')}</p>{data.generatedAt && <small className="workspace-updated">{t('workspace.lastUpdated')} {new Date(data.generatedAt).toLocaleString(locale, { timeZone: timezone })}</small>}</div><div className="workspace-topbar-actions"><span className={'workspace-status status-' + creator.status}>{label(creator.status, t)}</span><button className="workspace-refresh" type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={refreshing}>{refreshing ? t('workspace.refreshing') : t('workspace.refreshData')}</button></div></header>
      {creator.status !== 'approved' && <div className="workspace-notice"><ShieldCheck size={18}/><div><strong>{t('creatorDash.applicationStatus').replace('{status}', label(creator.status, t).toLowerCase())}</strong><p>{t('creatorDashboard.reviewGate')}</p>{creator.status === 'rejected' && creator.rejection_reason && <p><strong>{t('creatorDash.reviewFeedback')}</strong> {creator.rejection_reason}</p>}{creator.status === 'suspended' && creator.suspension_reason && <p><strong>{t('creatorDash.suspensionReason')}</strong> {creator.suspension_reason}</p>}{creator.status === 'rejected' && <Link className="button button-primary" to="/creator/onboarding">{t('creatorDash.resubmit')}</Link>}{creator.status === 'suspended' && <p>{t('creatorDash.suspendedDesc')}</p>}</div></div>}
      {creator.status === 'approved' && <section className="workspace-panel" id="public-profile">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('creatorDashboard.publicPresence')}</span><h2>{t('creatorDashboard.creatorProfile')}</h2></div><Link to={`/creators/${creator.id}`} className="button button-secondary">{t('creatorDashboard.viewPublicProfile')}</Link></div>
        {profileNotice && <p className="workspace-feedback success" role="status">{profileNotice}</p>}
        <form className="tutorial-form" onSubmit={saveProfile}>
          <label htmlFor="creator-profile-name">{t('creatorDashboard.publicName')}</label><input id="creator-profile-name" value={profileForm.publicName} onChange={event => setProfileForm(current => ({ ...current, publicName: event.target.value }))} minLength={2} maxLength={160} required/>
          <label htmlFor="creator-profile-bio">{t('creatorDashboard.biography')}</label><textarea id="creator-profile-bio" value={profileForm.biography} onChange={event => setProfileForm(current => ({ ...current, biography: event.target.value }))} maxLength={5000} rows={4}/>
          <label htmlFor="creator-profile-country">{t('creatorDashboard.countryCode')}</label><input id="creator-profile-country" value={profileForm.countryCode} onChange={event => setProfileForm(current => ({ ...current, countryCode: event.target.value.toUpperCase() }))} maxLength={2} placeholder={t('creatorDash.countryPlaceholder')}/>
          <label htmlFor="creator-profile-language">{t('creator.preferredLanguage')}</label><select id="creator-profile-language" value={profileForm.preferredLanguage} onChange={event => setProfileForm(current => ({ ...current, preferredLanguage: event.target.value }))} required>{languageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}</select><p className="field-hint">{t('creator.preferredLanguageHint')}</p>
          <label htmlFor="creator-profile-timezone">{t('creatorDashboard.timezone')}</label><input id="creator-profile-timezone" value={profileForm.timezone} onChange={event => setProfileForm(current => ({ ...current, timezone: event.target.value }))} maxLength={80} placeholder="Africa/Nairobi"/>
          <button className="button button-primary" type="submit" disabled={profileBusy}>{profileBusy ? t('creatorDash.saving') : t('creatorDash.saveProfile')}</button>
        </form>
      </section>}
      <section className="workspace-grid">
        <article className="workspace-panel" id="products"><span className="workspace-kicker">{t('creatorDashboard.catalogue')}</span><h2>{t('creatorDashboard.tutorials')}</h2>{(metrics.products || []).length ? metrics.products.map((row,i)=><div className="workspace-data-row" key={row.moderation_status + row.publication_status + i}><span>{label(row.moderation_status, t)} · {label(row.publication_status, t)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">{t('creatorDashboard.tutorialDescription')}</p>}{creator.status === 'approved' ? <Link className="button button-primary" to="/creator/tutorials">{t('creatorDashboard.openTutorials')}</Link> : <p className="workspace-empty">{t('creatorDashboard.tutorialLocked')}</p>}</article>
        <article className="workspace-panel" id="earnings"><span className="workspace-kicker">{t('creatorDashboard.salesPerformance')}</span><h2>{t('creatorDashboard.grossSales')}</h2>{(metrics.sales || []).length ? metrics.sales.map(row=><div className="workspace-data-row" key={row.currency_code}><span>{row.items_sold} gross item sales · {row.currency_code}</span><strong>{formatMinorAmount(row.creator_share_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">{t('creatorDashboard.noSales')}</p>}</article>
        <article className="workspace-panel" id="performance"><span className="workspace-kicker">{t('creatorDashboard.productPerformance')}</span><h2>{t('creatorDashboard.salesByTutorial')}</h2>{(metrics.productSales || []).length ? metrics.productSales.map(row => <div className="workspace-data-row" key={row.product_id + row.currency_code}><span><strong>{row.product_title_snapshot}</strong><small>{row.items_sold} paid item(s) · {row.currency_code} · gross {formatMinorAmount(row.gross_sales_minor, row.currency_code)}</small></span><strong>{formatMinorAmount(row.creator_share_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">{t('creatorDashboard.productPerformanceEmpty')}</p>}</article>
        <article className="workspace-panel"><span className="workspace-kicker">{t('creatorDashboard.trend30')}</span><h2>{t('creatorDashboard.dailyPaidSales')}</h2>{(metrics.dailySales || []).length ? metrics.dailySales.slice(-30).map(row => <div className="workspace-data-row" key={String(row.day) + row.currency_code}><span>{new Date(String(row.day).slice(0, 10) + 'T00:00:00.000Z').toLocaleDateString(locale, { timeZone: 'UTC' })} · {row.currency_code}<small>{row.items_sold} paid item(s)</small></span><strong>{formatMinorAmount(row.creator_share_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">{t('creatorDashboard.dailyTrendEmpty')}</p>}</article>
        <article className="workspace-panel"><span className="workspace-kicker">{t('creatorDashboard.ledgerBalances')}</span><h2>{t('creatorDashboard.earningsByCurrency')}</h2>{(metrics.balances || []).length ? metrics.balances.map(row=><div className="workspace-data-row" key={row.currency_code + row.account_purpose}><span>{label(row.account_purpose, t)} · {row.currency_code}</span><strong>{formatMinorAmount(row.balance_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">{t('creatorDashboard.balancesEmpty')}</p>}</article>
        <article className="workspace-panel" id="payouts"><span className="workspace-kicker">{t('creatorDashboard.payoutHistory')}</span><h2>{t('creatorDashboard.withdrawals')}</h2>
          <section className="payout-destination-section" aria-labelledby="payout-destination-heading">
            <h3 id="payout-destination-heading">{t('creatorDashboard.payoutDestination')}</h3>
            {payoutDestination ? <div className="workspace-data-row"><span>{label(payoutDestination.provider, t)} · {label(payoutDestination.provider_bank_code, t)} · {payoutDestination.currency_code}<small>{payoutDestination.masked_account} · {label(payoutDestination.provider_status, t)}</small></span><button type="button" className="button button-secondary" onClick={removePayoutDestination} disabled={payoutDestinationBusy}>{t('creatorDashboard.removeDestination')}</button></div> : <p className="workspace-empty">{t('creatorDashboard.noDestination')}</p>}
            {payoutDestinationNotice && <p className="workspace-feedback success" role="status">{payoutDestinationNotice}</p>}
            {payoutDestinationError && <p className="workspace-feedback error" role="alert">{payoutDestinationError}</p>}
            {!payoutSetupOpen && <button type="button" className="button button-secondary" onClick={openPayoutSetup} disabled={payoutDestinationBusy}>{payoutDestinationBusy ? t('creatorDash.loading') : payoutDestination ? t('creatorDash.changeDestination') : t('creatorDash.setupDestination')}</button>}
            {payoutSetupOpen && <form className="tutorial-form" onSubmit={savePayoutDestination}>
              <p className="workspace-footnote">{t('creatorDash.paystackKenyaNote')}</p>
              <label htmlFor="payout-account-holder">{t('creatorDashboard.accountHolder')}</label>
              <input id="payout-account-holder" value={payoutDestinationForm.accountHolderName} onChange={event => setPayoutDestinationForm(value => ({ ...value, accountHolderName: event.target.value }))} minLength={2} maxLength={160} autoComplete="name" required />
              <label htmlFor="payout-provider">{t('creatorDashboard.mobileProvider')}</label>
              <select id="payout-provider" value={payoutDestinationForm.providerCode} onChange={event => setPayoutDestinationForm(value => ({ ...value, providerCode: event.target.value }))} required>
                {payoutProviders.map(provider => <option key={provider.code} value={provider.code}>{provider.name}</option>)}
              </select>
              <label htmlFor="payout-phone">{t('creatorDashboard.mobilePhone')}</label>
              <input id="payout-phone" type="tel" inputMode="tel" autoComplete="tel" value={payoutDestinationForm.phoneNumber} onChange={event => setPayoutDestinationForm(value => ({ ...value, phoneNumber: event.target.value }))} placeholder={t('creatorDash.phonePlaceholder')} required />
              <label className="workspace-checkbox"><input type="checkbox" checked={payoutDestinationForm.confirmOwnership} onChange={event => setPayoutDestinationForm(value => ({ ...value, confirmOwnership: event.target.checked }))} required /> {t('creatorDash.confirmOwnership')}</label>
              <button className="button button-primary" type="submit" disabled={payoutDestinationBusy}>{payoutDestinationBusy ? t('creatorDash.saving') : t('creatorDash.registerDestination')}</button>
              <button className="button button-secondary" type="button" onClick={() => setPayoutSetupOpen(false)} disabled={payoutDestinationBusy}>{t('creatorDashboard.close')}</button>
            </form>}
          </section>
          {withdrawalNotice && <p className="workspace-feedback success" role="status">{withdrawalNotice}</p>}{withdrawalError && <p className="workspace-feedback error" role="alert">{withdrawalError}</p>}{availableBalances.length > 0 && <form className="tutorial-form" onSubmit={requestEarlyWithdrawal}>
          <label htmlFor="withdrawal-currency">{t('creatorDashboard.currency')}</label>
          <select id="withdrawal-currency" value={withdrawalCurrency || availableBalances[0].currency_code} onChange={event => { setWithdrawalCurrency(event.target.value); setWithdrawalAmount(''); setWithdrawalIdempotencyKey(createIdempotencyKey()); }}>
            {availableBalances.map(row => <option key={row.currency_code} value={row.currency_code}>{row.currency_code} · Available {formatMinorAmount(row.balance_minor, row.currency_code)}</option>)}
          </select>
          <label htmlFor="withdrawal-amount">{t('creatorDashboard.withdrawAmount')}</label>
          <input id="withdrawal-amount" type="text" inputMode="decimal" autoComplete="off" value={withdrawalAmount} onChange={event => { setWithdrawalAmount(event.target.value); setWithdrawalIdempotencyKey(createIdempotencyKey()); }} placeholder={t('creatorDash.enterAmount')} required />
          <p className="workspace-footnote">{t('creatorDash.withdrawalNote')}</p>
          <button className="button button-primary" type="submit" disabled={withdrawalBusy}>{withdrawalBusy ? t('creatorDash.submitting') : t('creatorDash.requestWithdrawal')}</button>
        </form>}{availableBalances.length === 0 && <p className="workspace-empty">{t('creatorDashboard.noWithdrawable')}</p>}<div className="payout-statement-summary" aria-label={t('creatorDash.statementTotals')}>
            <h3>{t('creatorDashboard.statementSummary')}</h3>
            {(payoutStatement?.statements || []).length ? payoutStatement.statements.map(row => <div className="workspace-data-row" key={row.currency_code}>
              <span><strong>{row.currency_code} · {row.payout_count} payout(s)</strong><small>{t('creatorDash.totalRequested')} {formatMinorAmount(row.total_requested_minor, row.currency_code)} · {t('creatorDash.inProgress')} {formatMinorAmount(row.in_progress_minor, row.currency_code)} · {t('creatorDash.failedHeld')} {formatMinorAmount(row.failed_held_minor, row.currency_code)} · {t('creatorDash.cancelled')} {formatMinorAmount(row.cancelled_minor, row.currency_code)}</small></span>
              <strong>{t('creatorDash.paid')} {formatMinorAmount(row.paid_minor, row.currency_code)}</strong>
            </div>) : <p className="workspace-empty">{t('creatorDashboard.statementEmpty')}</p>}
          </div>
          <div className="payout-history-list" aria-label={t('creatorDash.individualPayoutHistory')}>
            <h3>{t('creatorDashboard.individualPayoutHistory')}</h3>
            <p className="workspace-footnote">{t('creatorDashboard.payoutTimezoneNote')}</p>
            {payoutStatementError && <p className="workspace-feedback error" role="alert">{payoutStatementError}</p>}
            {(payoutStatement?.history || []).length ? payoutStatement.history.map(payout => <div className="workspace-data-row payout-history-row" key={payout.id}>
              <span>
                <strong>{label(payout.request_type, t)} · {label(payout.status, t)} · {payout.currency_code}</strong>
                <small>{t('creatorDash.reference')}: {payout.payout_reference} · {t('creatorDash.requested')} {new Date(payout.requested_at).toLocaleString(locale, { timeZone: timezone })}{payout.processed_at ? ` · ${t('creatorDash.processed')} ${new Date(payout.processed_at).toLocaleString(locale, { timeZone: timezone })}` : ''}</small>
                {payout.reservation_transaction_reference && <small>Ledger reservation: {payout.reservation_transaction_reference}</small>}
                {(payout.attempts || []).length > 0 && <details className="payout-attempt-details">
                  <summary>{payout.attempts.length} {t('creatorDash.providerAttempts')}</summary>
                  {payout.attempts.map(attempt => <div className="payout-attempt-row" key={attempt.id}>
                    <strong>{t('creatorDash.attempt')} {attempt.attempt_number} · {label(attempt.status, t)}</strong>
                    <small>{attempt.provider} · {attempt.provider_reference || 'No provider reference'} · {t('creatorDash.started')} {new Date(attempt.attempted_at).toLocaleString(locale, { timeZone: timezone })}{attempt.completed_at ? ` · ${t('creatorDash.completed')} ${new Date(attempt.completed_at).toLocaleString(locale, { timeZone: timezone })}` : ''}</small>
                    {attempt.failure_reason && <small className="payout-failure-reason">{t('creatorDash.failure')}: {attempt.failure_reason}</small>}
                  </div>)}
                </details>}
              </span>
              <strong>{formatMinorAmount(payout.amount_minor, payout.currency_code)}</strong>
            </div>) : <p className="workspace-empty">{t('creatorDashboard.noPayouts')}</p>}
            {payoutStatement?.pagination?.totalPages > 1 && <div className="payout-history-pagination">
              <button className="button button-secondary" type="button" onClick={() => setPayoutPage(page => Math.max(1, page - 1))} disabled={payoutPage <= 1 || refreshing}>{t('creatorDashboard.newerPayouts')}</button>
              <span>Page {payoutStatement.pagination.page} of {payoutStatement.pagination.totalPages} · {payoutStatement.pagination.total} records</span>
              <button className="button button-secondary" type="button" onClick={() => setPayoutPage(page => Math.min(payoutStatement.pagination.totalPages, page + 1))} disabled={payoutPage >= payoutStatement.pagination.totalPages || refreshing}>{t('creatorDashboard.olderPayouts')}</button>
            </div>}
          </div></article>
      </section>
      <section className="workspace-panel" id="product-reviews">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('creatorDashboard.learnerFeedback')}</span><h2>{t('creatorDashboard.productReviews')}</h2></div></div>
        <p className="workspace-footnote">{t('creatorDash.reviewsNote')}</p>
        {reviewError && <p className="workspace-feedback error" role="alert">{reviewError}</p>}
        {reviewNotice && <p className="workspace-feedback success" role="status">{reviewNotice}</p>}
        {productReviews.length ? <div className="workspace-data-list">{productReviews.map(review => <article className="workspace-data-row" key={review.review_id}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{review.product_title} · {review.rating}/5</strong>
            {review.review_title && <p>{review.review_title}</p>}
            {review.review_text && <p>{review.review_text}</p>}
            {review.creator_response && <p><strong>{t('creatorDashboard.publishedResponse')}</strong> {review.creator_response}</p>}
            {!review.creator_response && <form onSubmit={event => submitReviewResponse(event, review)} style={{ display: 'grid', gap: 8, marginTop: 10 }}>
              <label htmlFor={`creator-review-response-${review.review_id}`}>{t('creatorDashboard.respondReview')}</label>
              <textarea id={`creator-review-response-${review.review_id}`} rows={3} maxLength={2000} value={reviewResponses[review.review_id] || ''} onChange={event => setReviewResponses(current => ({ ...current, [review.review_id]: event.target.value }))} placeholder={t('creatorDash.responsePlaceholder')} required />
              <button className="button button-secondary" type="submit" disabled={reviewBusy === review.review_id || String(reviewResponses[review.review_id] || '').trim().length < 2}>{reviewBusy === review.review_id ? t('creatorDash.publishing') : t('creatorDash.publishResponse')}</button>
            </form>}
          </div>
        </article>)}</div> : <p className="workspace-empty">{t('creatorDashboard.noReviews')}</p>}
      </section>
      <p className="workspace-footnote">{t('creatorDash.currencyTotalsNote')}</p>
    </main>
  </div>;
}
