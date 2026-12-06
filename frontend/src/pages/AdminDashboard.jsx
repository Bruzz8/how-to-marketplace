import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Bell, BookOpen, CreditCard, Headset, LayoutDashboard, LogOut, Settings, ShieldCheck, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';
import { authClient } from '../lib/auth';
import { formatMinorAmount } from '../lib/money';

const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const count = rows => (rows || []).reduce((sum, row) => sum + Number(row.count || 0), 0);


const money = formatMinorAmount;


function CompanyProductEditor({ productId, categories, onSaved }) {
  const { t, locale, timezone } = useLanguage();
  const [languageOptions, setLanguageOptions] = useState([]);
  const [product, setProduct] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [versions, setVersions] = useState([]);
  const [versionForm, setVersionForm] = useState({ id: '', semantic: '', releaseNotes: '', currencyCode: 'USD', priceMinor: '0', isFree: true });
  const [versionBusy, setVersionBusy] = useState(false);
  const [publicationBusy, setPublicationBusy] = useState(false);
  const [lessonMedia, setLessonMedia] = useState({});
  const [mediaBusy, setMediaBusy] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [canEditLessons, setCanEditLessons] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [languageCode, setLanguageCode] = useState('en');
  const [categoryId, setCategoryId] = useState('');
  const [editingLessonId, setEditingLessonId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonIntroduction, setLessonIntroduction] = useState('');
  const [lessonContent, setLessonContent] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/catalogue/languages').then(result => { if (active) setLanguageOptions(result.languages || []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest('/api/admin/company-products/' + productId)
      .then(async result => {
        if (!active) return;
        const item = result.product || {};
        setProduct(item);
        setTitle(item.title || '');
        setShortDescription(item.short_description || '');
        setDescription(item.description || '');
        setLanguageCode(item.language_code || 'en');
        setCategoryId(item.category_id || '');
        setLessons(result.lessons || []);
        setCanEdit(Boolean(result.canEdit));
        setCanEditLessons(Boolean(result.canEditLessons));
        const versionResult = await apiRequest('/api/admin/company-products/' + productId + '/versions');
        if (active) setVersions(versionResult.versions || []);
        const mediaEntries = await Promise.all((result.lessons || []).map(async lesson => {
          try {
            const response = await apiRequest('/api/admin/company-products/' + productId + '/lessons/' + lesson.id + '/media');
            return [lesson.id, response.media || []];
          } catch { return [lesson.id, []]; }
        }));
        if (active) setLessonMedia(Object.fromEntries(mediaEntries));
      })
      .catch(err => { if (active) setError(err.message || 'Company product details could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId]);

  async function saveProduct(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await apiRequest('/api/admin/company-products/' + productId, {
        method: 'PATCH',
        body: JSON.stringify({ title, shortDescription, description, languageCode, categoryId: categoryId || null }),
      });
      setProduct(current => ({ ...current, ...result.product, category_id: result.categoryId }));
      setNotice('Company product information saved.');
      onSaved?.(result.product, lessons.length);
    } catch (err) {
      setError(err.message || 'Company product information could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function changePublication(action) {
    const labels = { publish: 'Publish the latest draft version?', unpublish: 'Remove this product from the public catalogue?', archive: 'Archive this product? This action cannot be undone here.' };
    if (!window.confirm(labels[action])) return;
    setPublicationBusy(true);
    setError('');
    setNotice('');
    try {
      const endpoint = action === 'publish'
        ? '/api/admin/company-products/' + productId + '/versions/' + product.version_id + '/publish'
        : '/api/admin/company-products/' + productId + '/' + action;
      await apiRequest(endpoint, { method: 'POST' });
      window.location.reload();
    } catch (err) {
      setError(err.message || 'The publication status could not be changed.');
    } finally { setPublicationBusy(false); }
  }

  function editVersion(version) {
    setVersionForm({
      id: version.id,
      semantic: `${version.major_version}.${version.minor_version}.${version.patch_version}`,
      releaseNotes: version.release_notes || '',
      currencyCode: version.currency_code || 'USD',
      priceMinor: String(version.price_minor ?? 0),
      isFree: Boolean(version.is_free),
    });
  }

  function resetVersionForm() {
    setVersionForm({ id: '', semantic: '', releaseNotes: '', currencyCode: 'USD', priceMinor: '0', isFree: true });
  }

  async function saveVersion(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    const parts = versionForm.semantic.trim().split('.');
    if (parts.length !== 3 || parts.some(part => !/^\\d+$/.test(part))) {
      setError('Enter the version as major.minor.patch, for example 1.1.0.');
      return;
    }
    const [majorVersion, minorVersion, patchVersion] = parts.map(Number);
    setVersionBusy(true);
    try {
      const payload = {
        majorVersion, minorVersion, patchVersion,
        versionLabel: versionForm.semantic.trim(),
        releaseNotes: versionForm.releaseNotes,
        currencyCode: versionForm.currencyCode,
        priceMinor: Number(versionForm.priceMinor),
        isFree: versionForm.isFree,
      };
      await apiRequest('/api/admin/company-products/' + productId + '/versions' + (versionForm.id ? '/' + versionForm.id : ''), {
        method: versionForm.id ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      if (!versionForm.id) {
        window.location.reload();
        return;
      }
      const refreshed = await apiRequest('/api/admin/company-products/' + productId + '/versions');
      setVersions(refreshed.versions || []);
      resetVersionForm();
      setNotice(versionForm.id ? 'Draft version updated.' : 'New draft version created.');
    } catch (err) {
      setError(err.message || 'The product version could not be saved.');
    } finally { setVersionBusy(false); }
  }

  async function archiveVersion(version) {
    if (!window.confirm(`Archive draft version ${version.version_label}?`)) return;
    setVersionBusy(true);
    setError('');
    try {
      await apiRequest('/api/admin/company-products/' + productId + '/versions/' + version.id + '/archive', { method: 'POST' });
      const refreshed = await apiRequest('/api/admin/company-products/' + productId + '/versions');
      setVersions(refreshed.versions || []);
      if (versionForm.id === version.id) resetVersionForm();
      setNotice('Draft version archived. Published versions and existing customer entitlements are not changed.');
    } catch (err) { setError(err.message || 'The version could not be archived.'); }
    finally { setVersionBusy(false); }
  }

  async function uploadLessonFile(lesson, file) {
    if (!file) return;
    setError('');
    setNotice('');
    setMediaBusy(lesson.id);
    try {
      const result = await apiRequest('/api/admin/company-products/' + productId + '/lessons/' + lesson.id + '/media', {
        method: 'POST',
        headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
        body: await file.arrayBuffer(),
      });
      setLessonMedia(current => ({ ...current, [lesson.id]: [...(current[lesson.id] || []), result.media] }));
      setNotice('Learning file uploaded and stored privately.');
    } catch (err) {
      setError(err.message || 'The learning file could not be uploaded.');
    } finally { setMediaBusy(''); }
  }

  async function removeLessonFile(lesson, media) {
    if (!window.confirm('Remove this learning file from the draft?')) return;
    setError('');
    setMediaBusy(media.id);
    try {
      await apiRequest('/api/admin/company-products/' + productId + '/lessons/' + lesson.id + '/media/' + media.id, { method: 'DELETE' });
      setLessonMedia(current => ({ ...current, [lesson.id]: (current[lesson.id] || []).filter(item => item.id !== media.id) }));
      setNotice('Learning file removed.');
    } catch (err) { setError(err.message || 'The learning file could not be removed.'); }
    finally { setMediaBusy(''); }
  }

  function beginLessonEdit(lesson) {
    setEditingLessonId(lesson.id);
    setLessonTitle(lesson.title || '');
    setLessonIntroduction(lesson.introduction || '');
    setLessonContent(lesson.content || '');
  }

  function resetLessonEditor() {
    setEditingLessonId('');
    setLessonTitle('');
    setLessonIntroduction('');
    setLessonContent('');
  }

  async function saveLesson(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    const editing = Boolean(editingLessonId);
    const endpoint = '/api/admin/company-products/' + productId + '/lessons' +
      (editing ? '/' + editingLessonId : '');
    try {
      const result = await apiRequest(endpoint, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({ title: lessonTitle, introduction: lessonIntroduction, content: lessonContent }),
      });
      setLessons(current => editing
        ? current.map(lesson => lesson.id === editingLessonId ? result.lesson : lesson)
        : [...current, result.lesson]);
      const nextCount = editing ? lessons.length : lessons.length + 1;
      onSaved?.(product, nextCount);
      resetLessonEditor();
      setNotice(editing ? 'Lesson changes saved.' : 'Lesson added to the company product draft.');
    } catch (err) {
      setError(err.message || 'The lesson could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p role="status">{t('admin.loadingCompanyProductEditor')}</p>;
  return <section className="workspace-panel" aria-label={t('admin.companyEditor')}>
    {error && <p className="workspace-feedback error" role="alert">{error}</p>}
    {notice && <p className="workspace-feedback success" role="status">{notice}</p>}
    <div className="tutorial-form-actions" aria-label={t('admin.publicationControls')}>
      <span className="workspace-finance-period">Status: {product?.publication_status || 'draft'}</span>
      {product?.version_status === 'draft' && <button type="button" className="button button-primary" disabled={publicationBusy} onClick={() => changePublication('publish')}>{t('admin.publishDraft')}</button>}
      {product?.publication_status === 'published' && <button type="button" className="button button-secondary" disabled={publicationBusy} onClick={() => changePublication('unpublish')}>{t('admin.unpublish')}</button>}
      {['draft', 'unpublished'].includes(product?.publication_status) && <button type="button" className="button button-secondary" disabled={publicationBusy} onClick={() => changePublication('archive')}>{t('admin.archiveProduct')}</button>}
    </div>
    <form className="tutorial-form" onSubmit={saveProduct} aria-labelledby="company-edit-heading">
      <h3 id="company-edit-heading">{t('admin.editCompanyProduct')}</h3>
      <label htmlFor="company-edit-title">{t('admin.productTitle')}</label>
      <input id="company-edit-title" value={title} onChange={event => setTitle(event.target.value)} minLength={4} maxLength={220} required disabled={!canEdit || busy}/>
      <label htmlFor="company-edit-short">{t('admin.shortDescription')}</label>
      <input id="company-edit-short" value={shortDescription} onChange={event => setShortDescription(event.target.value)} maxLength={500} disabled={!canEdit || busy}/>
      <label htmlFor="company-edit-description">{t('admin.fullDescription')}</label>
      <textarea id="company-edit-description" rows="4" maxLength={20000} value={description} onChange={event => setDescription(event.target.value)} disabled={!canEdit || busy}/>
      <label htmlFor="company-edit-category">{t('admin.category')}</label>
      <select id="company-edit-category" value={categoryId} onChange={event => setCategoryId(event.target.value)} disabled={!canEdit || busy}>
        <option value="">{t('admin.noCategory')}</option>
        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
      <label htmlFor="company-edit-language">{t('creator.contentLanguage')}</label>
      <select id="company-edit-language" value={languageCode} onChange={event => setLanguageCode(event.target.value)} required disabled={!canEdit || busy}>
        {languageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}
      </select>
      <p className="field-hint">{t('creator.contentLanguageHint')}</p>
      <button className="button button-primary" type="submit" disabled={!canEdit || busy}>{busy ? 'Saving…' : 'Save product information'}</button>
      {!canEdit && <p className="workspace-empty" role="status">{t('admin.lockedAfterPublication')}</p>}
    </form>
    <section className="workspace-panel company-product-preview" aria-labelledby="company-preview-heading">
      <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.storefrontPreview')}</span><h3 id="company-preview-heading">{t('admin.customerProductPreview')}</h3></div><span className="workspace-finance-period">{t('admin.draftNotPublic')}</span></div>
      {product?.cover_image_url && <img src={product.cover_image_url} alt={product.title ? `Cover for ${product.title}` : 'Product cover'} loading="lazy"/>}
      <h2>{title || 'Untitled product'}</h2>
      {shortDescription && <p>{shortDescription}</p>}
      {description && <p>{description}</p>}
      <div className="workspace-data-row"><span>{t('admin.versionLanguage')}<small>{product?.version_label || t('admin.versionNotCreated')} · {(languageCode || 'en').toUpperCase()}</small></span><strong>{product?.is_free ? t('admin.free') : product?.price_minor != null ? money(product.price_minor, product.currency_code || 'USD') : t('admin.priceNotSet')}</strong></div>
      <h4>{t('admin.whatCustomersLearn')}</h4>
      {lessons.length ? <ol>{lessons.map(lesson => <li key={lesson.id}><strong>{lesson.title}</strong>{lesson.introduction && <p>{lesson.introduction}</p>}</li>)}</ol> : <p className="workspace-empty">{t('admin.addLessons')}</p>}
    </section>
    <section className="workspace-panel" aria-labelledby="company-version-heading">
      <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.releaseManagement')}</span><h3 id="company-version-heading">{t('admin.productVersions')}</h3></div></div>
      {versions.map(version => <div className="workspace-data-row" key={version.id}>
        <span><strong>{version.version_label}</strong><small>{version.status} · {version.is_free ? 'Free' : money(version.price_minor, version.currency_code)} · {version.lesson_count} lesson(s)</small></span>
        {version.status === 'draft' && <div className="tutorial-form-actions"><button type="button" className="button button-secondary" disabled={versionBusy} onClick={() => editVersion(version)}>{t('admin.edit')}</button><button type="button" className="button button-secondary" disabled={versionBusy} onClick={() => archiveVersion(version)}>{t('admin.archive')}</button></div>}
      </div>)}
      <form className="tutorial-form" onSubmit={saveVersion}>
        <h4>{versionForm.id ? 'Edit draft version' : 'Create a new version'}</h4>
        <label htmlFor="company-version-semantic">{t('admin.semanticVersionPlaceholder')}</label>
        <input id="company-version-semantic" value={versionForm.semantic} onChange={event => setVersionForm(current => ({ ...current, semantic: event.target.value }))} placeholder="1.1.0" required disabled={versionBusy}/>
        <label htmlFor="company-version-notes">{t('admin.releaseNotes')}</label>
        <textarea id="company-version-notes" rows="3" maxLength="10000" value={versionForm.releaseNotes} onChange={event => setVersionForm(current => ({ ...current, releaseNotes: event.target.value }))} disabled={versionBusy}/>
        <label htmlFor="company-version-currency">{t('admin.currencyCode')}</label>
        <input id="company-version-currency" value={versionForm.currencyCode} onChange={event => setVersionForm(current => ({ ...current, currencyCode: event.target.value.toUpperCase() }))} minLength={3} maxLength={3} required disabled={versionBusy}/>
        <label htmlFor="company-version-price">{t('admin.priceMinor')}</label>
        <input id="company-version-price" type="number" min="0" step="1" value={versionForm.priceMinor} onChange={event => setVersionForm(current => ({ ...current, priceMinor: event.target.value }))} required disabled={versionBusy || versionForm.isFree}/>
        <label><input type="checkbox" checked={versionForm.isFree} onChange={event => setVersionForm(current => ({ ...current, isFree: event.target.checked, priceMinor: event.target.checked ? '0' : current.priceMinor === '0' ? '1' : current.priceMinor }))} disabled={versionBusy}/> {t('admin.versionFree')}</label>
        <div className="tutorial-form-actions"><button className="button button-primary" type="submit" disabled={versionBusy}>{versionBusy ? t('admin.saving') : versionForm.id ? t('admin.saveVersion') : t('admin.createVersion')}</button>{versionForm.id && <button className="button button-secondary" type="button" onClick={resetVersionForm} disabled={versionBusy}>{t('admin.cancel')}</button>}</div>
        <p className="workspace-empty">New versions must be greater than existing versions. Published versions cannot be edited or archived here; customer purchases remain tied to their exact version.</p>
      </form>
    </section>
    <section className="tutorial-list-panel" aria-labelledby="company-edit-lessons-heading">
      <h3 id="company-edit-lessons-heading">{t('admin.lessonsInProduct')}</h3>
      {lessons.length ? <div className="tutorial-list">{lessons.map((lesson, index) => <article className="lesson-row" key={lesson.id}>
        <span className="lesson-number">{index + 1}</span>
        <div><strong>{lesson.title}</strong><p>{lesson.introduction || (lesson.content || '').slice(0, 180) || 'No introduction added.'}</p></div>
        {canEditLessons && <button type="button" className="button button-secondary" onClick={() => beginLessonEdit(lesson)}>{t('admin.editLesson')}</button>}
        <div className="lesson-media-manager">
          <strong>{t('admin.learningFiles')}</strong>
          {(lessonMedia[lesson.id] || []).map(media => <div className="workspace-data-row" key={media.id}>
            <span>{media.original_filename || media.media_type}<small>{media.media_type} · {Math.ceil(Number(media.size_bytes || 0) / 1024)} KB</small></span>
            {canEditLessons && <button type="button" className="button button-secondary" disabled={Boolean(mediaBusy)} onClick={() => removeLessonFile(lesson, media)}>{t('admin.remove')}</button>}
          </div>)}
          {canEditLessons && <label className="lesson-media-upload">Add image, video or PDF
            <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf" disabled={Boolean(mediaBusy)} onChange={event => { const file = event.target.files?.[0]; if (file) uploadLessonFile(lesson, file); event.target.value = ''; }}/>
          </label>}
          {mediaBusy === lesson.id && <small role="status">{t('admin.uploadingLearningFile')}</small>}
        </div>
      </article>)}</div> : <p className="workspace-empty">{t('admin.noLessons')}</p>}
    </section>
    <form className="tutorial-form" onSubmit={saveLesson} aria-labelledby="company-lesson-editor-heading">
      <h3 id="company-lesson-editor-heading">{editingLessonId ? 'Edit selected lesson' : 'Add a lesson'}</h3>
      <label htmlFor="company-lesson-title">{t('admin.lessonTitle')}</label>
      <input id="company-lesson-title" value={lessonTitle} onChange={event => setLessonTitle(event.target.value)} minLength={2} maxLength={220} required disabled={!canEditLessons || busy}/>
      <label htmlFor="company-lesson-introduction">{t('admin.lessonIntroduction')}</label>
      <textarea id="company-lesson-introduction" value={lessonIntroduction} onChange={event => setLessonIntroduction(event.target.value)} rows="2" maxLength={5000} disabled={!canEditLessons || busy}/>
      <label htmlFor="company-lesson-content">{t('admin.lessonContent')}</label>
      <textarea id="company-lesson-content" value={lessonContent} onChange={event => setLessonContent(event.target.value)} rows="8" maxLength={50000} disabled={!canEditLessons || busy} placeholder={t('admin.lessonContentPlaceholder')}/>
      <div className="tutorial-form-actions">
        <button className="button button-primary" type="submit" disabled={!canEdit || busy}>{busy ? 'Saving…' : editingLessonId ? 'Save lesson changes' : 'Add lesson'}</button>
        {editingLessonId && <button className="button button-secondary" type="button" onClick={resetLessonEditor}>{t('admin.cancelEdit')}</button>}
      </div>
    </form>
  </section>;
}

function FinancialAnalytics({ financial, payouts }) {
  const { t, locale } = useLanguage();
  const sales = financial?.paidSales || [];
  const shares = financial?.revenueShares || [];
  const refunds = financial?.refunds || [];
  const balances = financial?.ledgerBalances || [];
  const currencies = [...new Set([
    ...sales.map(row => row.currency_code),
    ...shares.map(row => row.currency_code),
    ...refunds.map(row => row.currency_code),
    ...balances.map(row => row.currency_code),
  ])].sort();

  const byCurrency = currency => ({
    sale: sales.find(row => row.currency_code === currency) || {},
    share: shares.find(row => row.currency_code === currency) || {},
    refund: refunds.find(row => row.currency_code === currency) || {},
    accounts: balances.filter(row => row.currency_code === currency),
  });

  const purposeLabels = {
    creator_pending: 'Creator pending',
    creator_available: 'Creator available',
    creator_reserved: 'Creator reserved',
    creator_paid: 'Creator paid',
    platform_commission: 'Platform commission',
    payment_clearing: 'Payment clearing',
    platform_cash: 'Platform cash',
    refunds: 'Refund liability',
    payout_clearing: 'Payout clearing',
  };
  const trend = financial?.dailyPaidOrders || [];
  const peak = Math.max(1, ...trend.map(row => Number(row.paid_orders || 0)));

  return <section className="workspace-panel workspace-finance" id="financials">
    <div className="workspace-panel-heading">
      <div><span className="workspace-kicker">{t('admin.financeKicker')}</span><h2>{t('admin.platformMoneyOverview')}</h2></div>
      <span className="workspace-finance-period">{t('admin.lifetimeTotalsCurrency')}</span>
    </div>
    <p className="workspace-finance-intro">{t('admin.financeIntro')}</p>
    {currencies.length ? <div className="workspace-table-wrap" role="region" aria-label={t('admin.financialOverviewTable')} tabIndex="0">
      <table className="workspace-finance-table">
        <thead><tr><th scope="col">{t('admin.currency')}</th><th scope="col">{t('admin.ordersPaid')}</th><th scope="col">{t('admin.salesSubtotal')}</th><th scope="col">{t('admin.customerPaid')}</th><th scope="col">{t('admin.grossCreatorShare')}</th><th scope="col">{t('admin.grossPlatformShare')}</th><th scope="col">{t('admin.processingFees')}</th><th scope="col">{t('admin.refunded')}</th></tr></thead>
        <tbody>{currencies.map(currency => {
          const row = byCurrency(currency);
          return <tr key={currency}>
            <th scope="row">{currency}</th>
            <td>{Number(row.sale.paid_order_count || 0).toLocaleString(locale)}</td>
            <td>{money(row.sale.gross_sales_minor, currency)}</td>
            <td>{money(row.sale.customer_paid_minor, currency)}</td>
            <td>{money(row.share.creator_share_minor, currency)}</td>
            <td>{money(row.share.platform_share_minor, currency)}</td>
            <td>{money(row.sale.processing_fees_minor, currency)}</td>
            <td>{money(row.refund.refunded_minor, currency)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <p className="workspace-empty">{t('admin.noFinancialActivity')}</p>}
    <div className="workspace-finance-lower">
      <div>
        <h3>{t('admin.ledgerBalances')}</h3>
        {balances.length ? balances.map(row => <div className="workspace-data-row" key={row.currency_code + row.account_purpose}>
          <span>{purposeLabels[row.account_purpose] || label(row.account_purpose)}<small>{row.currency_code}</small></span>
          <strong>{money(row.balance_minor, row.currency_code)}</strong>
        </div>) : <p className="workspace-empty">{t('admin.noLedgerBalances')}</p>}
      </div>
      <div>
        <h3>{t('admin.payoutCommitments')}</h3>
        {(payouts || []).length ? payouts.map((row, index) => <div className="workspace-data-row" key={row.status + row.currency_code + index}>
          <span>{label(row.status)}<small>{row.count} payout(s) · {row.currency_code}</small></span>
          <strong>{money(row.amount_minor, row.currency_code)}</strong>
        </div>) : <p className="workspace-empty">{t('admin.noPayoutRecords')}</p>}
      </div>
    </div>
    <div className="workspace-finance-trend">
      <div><h3>{t('admin.paidOrdersLast30Days')}</h3><p>{t('admin.dailyCompletedOrders')}</p></div>
      {trend.length ? <div className="workspace-trend-bars" role="img" aria-label={trend.map(row => `${row.day}: ${row.paid_orders} paid orders`).join('; ')}>
        {trend.map(row => <div className="workspace-trend-day" key={row.day} title={`${row.day}: ${row.paid_orders} paid orders`}>
          <span style={{ height: `${Math.max(4, (Number(row.paid_orders || 0) / peak) * 100)}%` }} />
        </div>)}
      </div> : <p className="workspace-empty">{t('admin.noDailyPaidOrders')}</p>}
    </div>
    <p className="workspace-finance-note">Gross sales include orders that were paid and later partially or fully refunded; successful refunds are shown separately. Creator/platform shares come from order-item snapshots; balances are derived from posted, active ledger accounts.</p>
  </section>;
}

function Metric({ icon: Icon, title, value, detail }) {
  return <article className="workspace-metric"><span className="workspace-metric-icon"><Icon size={19}/></span><div><span>{title}</span><strong>{value}</strong><small>{detail}</small></div></article>;
}

export default function AdminDashboard() {
  const { t, locale, timezone } = useLanguage();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [applications, setApplications] = useState([]);
  const [reviewNotes, setReviewNotes] = useState({});
  const [reviewBusy, setReviewBusy] = useState('');
  const [creatorStatusBusy, setCreatorStatusBusy] = useState('');
  const [creatorStatusNotes, setCreatorStatusNotes] = useState({});
  const [reviewError, setReviewError] = useState('');
  const [productApplications, setProductApplications] = useState([]);
  const [productReviewNotes, setProductReviewNotes] = useState({});
  const [productReviewBusy, setProductReviewBusy] = useState('');
  const [productReviewError, setProductReviewError] = useState('');
  const [translationApplications, setTranslationApplications] = useState([]);
  const [translationReviewNotes, setTranslationReviewNotes] = useState({});
  const [translationReviewBusy, setTranslationReviewBusy] = useState('');
  const [translationReviewError, setTranslationReviewError] = useState('');
  const [moderationReports, setModerationReports] = useState([]);
  const [moderationReportError, setModerationReportError] = useState('');
  const [moderationReportNotes, setModerationReportNotes] = useState({});
  const [moderationReportBusy, setModerationReportBusy] = useState('');
  const [copyrightNotices, setCopyrightNotices] = useState([]);
  const [copyrightNoticeError, setCopyrightNoticeError] = useState('');
  const [copyrightNoticeNotes, setCopyrightNoticeNotes] = useState({});
  const [copyrightNoticeBusy, setCopyrightNoticeBusy] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [companyProducts, setCompanyProducts] = useState([]);
  const [companyCategories, setCompanyCategories] = useState([]);
  const [companyCategoryId, setCompanyCategoryId] = useState('');
  const [companyLanguage, setCompanyLanguage] = useState('en');
  const [companyLanguageOptions, setCompanyLanguageOptions] = useState([]);
  const [companyBusy, setCompanyBusy] = useState(false);
  const [companyError, setCompanyError] = useState('');
  const [companyNotice, setCompanyNotice] = useState('');
  const [companyTitle, setCompanyTitle] = useState('');
  const [companyShortDescription, setCompanyShortDescription] = useState('');
  const [companyDescription, setCompanyDescription] = useState('');
  const [companyCurrency, setCompanyCurrency] = useState('USD');
  const [companyPriceMinor, setCompanyPriceMinor] = useState('0');
  const [companyIsFree, setCompanyIsFree] = useState(true);
  const [selectedCompanyProduct, setSelectedCompanyProduct] = useState('');
  const [companyCoverBusy, setCompanyCoverBusy] = useState(false);
  const [companyTranslationRows, setCompanyTranslationRows] = useState([]);
  const [companyTranslationLocale, setCompanyTranslationLocale] = useState('');
  const [companyTranslationForm, setCompanyTranslationForm] = useState({ title: '', shortDescription: '', description: '' });
  const [companyTranslationBusy, setCompanyTranslationBusy] = useState(false);
  const [companyTranslationError, setCompanyTranslationError] = useState('');
  const [companyTranslationNotice, setCompanyTranslationNotice] = useState('');
  const [paymentExceptions, setPaymentExceptions] = useState([]);
  const [paymentExceptionsError, setPaymentExceptionsError] = useState('');
  const [paymentReviewNotes, setPaymentReviewNotes] = useState({});
  const [paymentReviewBusy, setPaymentReviewBusy] = useState('');
  const [payoutQueue, setPayoutQueue] = useState([]);
  const [payoutQueueError, setPayoutQueueError] = useState('');
  const [payoutQueueBusy, setPayoutQueueBusy] = useState('');
  const [payoutApprovalReasons, setPayoutApprovalReasons] = useState({});

  useEffect(() => {
    let active = true;
    if (refreshKey > 0) setRefreshing(true);
    apiRequest('/api/admin/overview')
      .then(async result => {
        if (!active) return;
        setData(result);
        setStatus('ready');
        if (result.permissions?.includes('creators.review')) {
          try {
            const queue = await apiRequest('/api/admin/creators/applications');
            if (active) setApplications(queue.applications || []);
          } catch (err) {
            if (active) setReviewError(err.message || 'Creator applications could not be loaded.');
          }
        }
        if (result.permissions?.includes('products.moderate')) {
          try {
            const queue = await apiRequest('/api/admin/products/queue');
            if (active) setProductApplications(queue.products || []);
          } catch (err) {
            if (active) setProductReviewError(err.message || 'Submitted tutorials could not be loaded.');
          }
        }
        if (result.permissions?.includes('products.moderate')) {
          try {
            const queue = await apiRequest('/api/admin/product-translations/queue');
            if (active) setTranslationApplications(queue.translations || []);
          } catch (err) {
            if (active) setTranslationReviewError(err.message || t('admin.translationReviewError'));
          }
        }
        if (result.permissions?.includes('products.moderate')) {
          try {
            const queue = await apiRequest('/api/admin/reports');
            if (active) setModerationReports(queue.reports || []);
          } catch (err) {
            if (active) setModerationReportError(err.message || 'Moderation reports could not be loaded.');
          }
        }
        if (result.permissions?.includes('products.moderate')) {
          try {
            const queue = await apiRequest('/api/admin/copyright-notices');
            if (active) setCopyrightNotices(queue.notices || []);
          } catch (err) {
            if (active) setCopyrightNoticeError(err.message || 'Copyright notices could not be loaded.');
          }
        }
        if (result.permissions?.includes('company_products.manage')) {
          try {
            const [catalogue, categoryResult, languageResult] = await Promise.all([
              apiRequest('/api/admin/company-products'),
              apiRequest('/api/admin/company-products/categories'),
              apiRequest('/api/catalogue/languages'),
            ]);
            if (active) {
              setCompanyProducts(catalogue.products || []);
              setCompanyCategories(categoryResult.categories || []);
              setCompanyLanguageOptions(languageResult.languages || []);
              if (catalogue.products?.length) setSelectedCompanyProduct(catalogue.products[0].id);
            }
          } catch (err) {
            if (active) setCompanyError(err.message || 'Company products could not be loaded.');
          }
        }
        if (result.permissions?.includes('payments.reconcile')) {
          try {
            const queue = await apiRequest('/api/admin/payments/exceptions');
            if (active) setPaymentExceptions(queue.exceptions || []);
          } catch (err) {
            if (active) setPaymentExceptionsError(err.message || 'Payment exceptions could not be loaded.');
          }
        }

        if (result.permissions?.includes('payouts.manage')) {
          try {
            const queue = await apiRequest('/api/admin/payouts');
            if (active) setPayoutQueue(queue.payouts || []);
          } catch (err) {
            if (active) setPayoutQueueError(err.message || 'Creator payouts could not be loaded.');
          }
        }
      })
      .catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } })
      .finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [refreshKey]);

  async function reviewApplication(applicationId, decision) {
    const reason = (reviewNotes[applicationId] || '').trim();
    if (decision === 'rejected' && reason.length < 5) {
      setReviewError('Add a clear rejection reason of at least 5 characters before rejecting.');
      return;
    }

    setReviewError('');
    setReviewBusy(applicationId);
    try {
      const result = await apiRequest(`/api/admin/creators/applications/${applicationId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason }),
      });
      setApplications(current => current.map(item =>
        item.id === applicationId ? { ...item, status: result.application.status } : item
      ));
      setReviewNotes(current => ({ ...current, [applicationId]: '' }));
    } catch (err) {
      setReviewError(err.message || 'The application could not be reviewed.');
    } finally {
      setReviewBusy('');
    }
  }


  async function changeCreatorStatus(creatorId, decision) {
    const reason = (creatorStatusNotes[creatorId] || '').trim();
    if (decision === 'suspend' && reason.length < 5) {
      setReviewError('Add a clear suspension reason of at least 5 characters.');
      return;
    }
    setReviewError('');
    setCreatorStatusBusy(creatorId);
    try {
      const result = await apiRequest('/api/admin/creators/' + creatorId + '/suspension', {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason }),
      });
      setApplications(current => current.map(item => item.id === creatorId ? { ...item, status: result.creator.status, suspension_reason: result.creator.suspension_reason } : item));
      setCreatorStatusNotes(current => ({ ...current, [creatorId]: '' }));
    } catch (err) { setReviewError(err.message || 'Creator access could not be changed.'); }
    finally { setCreatorStatusBusy(''); }
  }

  async function createCompanyProduct(event) {
    event.preventDefault();
    setCompanyError('');
    setCompanyNotice('');
    setCompanyBusy(true);
    try {
      const result = await apiRequest('/api/admin/company-products', {
        method: 'POST',
        body: JSON.stringify({
          title: companyTitle,
          shortDescription: companyShortDescription,
          description: companyDescription,
          currencyCode: companyCurrency,
          priceMinor: companyIsFree ? 0 : Number(companyPriceMinor),
          isFree: companyIsFree,
          categoryId: companyCategoryId || null,
          languageCode: companyLanguage,
        }),
      });
      setCompanyProducts(current => [result.product ? {
        ...result.product,
        version_id: result.version.id,
        version_label: result.version.version_label,
        price_minor: result.version.price_minor,
        currency_code: result.version.currency_code,
        is_free: result.version.is_free,
        version_status: result.version.status,
        lesson_count: 0,
      } : result.product, ...current]);
      setSelectedCompanyProduct(result.product.id);
      setCompanyTitle('');
      setCompanyShortDescription('');
      setCompanyDescription('');
      setCompanyNotice('Company product draft created. Add its lesson content below; it is not yet published or available for purchase.');
    } catch (err) {
      setCompanyError(err.message || 'Company product could not be created.');
    } finally {
      setCompanyBusy(false);
    }
  }

  async function uploadCompanyCover(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedCompanyProduct) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setCompanyError('Choose a JPEG, PNG or WebP image smaller than 5 MB.');
      return;
    }
    setCompanyError('');
    setCompanyNotice('');
    setCompanyCoverBusy(true);
    try {
      const result = await apiRequest(`/api/admin/company-products/${selectedCompanyProduct}/cover-image`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      setCompanyProducts(current => current.map(product => product.id === selectedCompanyProduct
        ? { ...product, cover_image_url: result.coverImage.url }
        : product));
      setCompanyNotice('Product cover image uploaded and optimized.');
    } catch (err) {
      setCompanyError(err.message || 'The cover image could not be uploaded.');
    } finally {
      setCompanyCoverBusy(false);
    }
  }


  async function reviewProduct(productId, decision) {
    const notes = (productReviewNotes[productId] || '').trim();
    if (decision === 'rejected' && notes.length < 5) {
      setProductReviewError('Add clear feedback of at least 5 characters before returning a tutorial.');
      return;
    }

    setProductReviewError('');
    setProductReviewBusy(productId);
    try {
      await apiRequest(`/api/admin/products/${productId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, notes }),
      });
      setProductApplications(current => current.filter(item => item.id !== productId));
      setProductReviewNotes(current => ({ ...current, [productId]: '' }));
    } catch (err) {
      setProductReviewError(err.message || 'The tutorial review could not be completed.');
    } finally {
      setProductReviewBusy('');
    }
  }

  useEffect(() => {
    let active = true;
    if (!selectedCompanyProduct) { setCompanyTranslationRows([]); setCompanyTranslationLocale(''); return () => { active = false; }; }
    apiRequest('/api/admin/company-products/' + selectedCompanyProduct + '/translations')
      .then(result => {
        if (!active) return;
        const rows = result.translations || [];
        const options = companyLanguageOptions.filter(option => option.locale_code !== result.originalLanguage);
        const nextLocale = options.some(option => option.locale_code === companyTranslationLocale) ? companyTranslationLocale : (options[0]?.locale_code || '');
        const selected = rows.find(row => row.locale_code === nextLocale);
        setCompanyTranslationRows(rows); setCompanyTranslationLocale(nextLocale);
        setCompanyTranslationForm({ title: selected?.draft_title || selected?.approved_title || '', shortDescription: selected?.draft_short_description || selected?.approved_short_description || '', description: selected?.draft_description || selected?.approved_description || '' });
        setCompanyTranslationError('');
      })
      .catch(err => { if (active) setCompanyTranslationError(err.message || t('creatorTutorials.translationLoadError')); });
    return () => { active = false; };
  }, [selectedCompanyProduct, companyLanguageOptions]);

  function selectCompanyTranslationLocale(nextLocale) {
    const selected = companyTranslationRows.find(row => row.locale_code === nextLocale);
    setCompanyTranslationLocale(nextLocale);
    setCompanyTranslationForm({ title: selected?.draft_title || selected?.approved_title || '', shortDescription: selected?.draft_short_description || selected?.approved_short_description || '', description: selected?.draft_description || selected?.approved_description || '' });
  }

  async function submitCompanyTranslation(event) {
    event.preventDefault();
    if (!selectedCompanyProduct || !companyTranslationLocale) return;
    setCompanyTranslationBusy(true); setCompanyTranslationError(''); setCompanyTranslationNotice('');
    try {
      await apiRequest('/api/admin/company-products/' + selectedCompanyProduct + '/translations', { method: 'PUT', body: JSON.stringify({ localeCode: companyTranslationLocale, ...companyTranslationForm }) });
      const refreshed = await apiRequest('/api/admin/company-products/' + selectedCompanyProduct + '/translations');
      setCompanyTranslationRows(refreshed.translations || []);
      setCompanyTranslationNotice(t('creatorTutorials.translationSubmitted'));
    } catch (err) { setCompanyTranslationError(err.message || t('creatorTutorials.translationSubmitError')); }
    finally { setCompanyTranslationBusy(false); }
  }
  async function reviewProductTranslation(translationId, decision) {
    const notes = String(translationReviewNotes[translationId] || '').trim();
    if (decision === 'rejected' && notes.length < 5) {
      setTranslationReviewError(t('admin.translationRejectReason'));
      return;
    }
    setTranslationReviewError('');
    setTranslationReviewBusy(translationId);
    try {
      await apiRequest('/api/admin/product-translations/' + translationId + '/review', {
        method: 'PATCH',
        body: JSON.stringify({ decision, notes }),
      });
      setTranslationApplications(current => current.filter(item => item.id !== translationId));
      setTranslationReviewNotes(current => ({ ...current, [translationId]: '' }));
    } catch (err) {
      setTranslationReviewError(err.message || t('admin.translationReviewError'));
    } finally {
      setTranslationReviewBusy('');
    }
  }

  async function moderateReport(report, decision) {
    const reason = String(moderationReportNotes[report.report_type + ':' + report.id] || '').trim();
    if (reason.length < 5) {
      setModerationReportError('Add a moderation reason of at least 5 characters.');
      return;
    }
    const key = report.report_type + ':' + report.id;
    setModerationReportError('');
    setModerationReportBusy(key);
    try {
      await apiRequest(`/api/admin/reports/${report.report_type}/${report.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason }),
      });
      setModerationReports(current => decision === 'reviewing'
        ? current.map(item => item.id === report.id && item.report_type === report.report_type ? { ...item, status: 'reviewing' } : item)
        : current.filter(item => item.id !== report.id || item.report_type !== report.report_type));
    } catch (err) {
      setModerationReportError(err.message || 'The report could not be updated.');
    } finally { setModerationReportBusy(''); }
  }

  async function decideCopyrightNotice(notice, decision) {
    const reason = String(copyrightNoticeNotes[notice.id] || '').trim();
    if (reason.length < 5) {
      setCopyrightNoticeError('Add a decision reason of at least 5 characters.');
      return;
    }
    setCopyrightNoticeError('');
    setCopyrightNoticeBusy(notice.id);
    try {
      await apiRequest(`/api/admin/copyright-notices/${notice.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason }),
      });
      setCopyrightNotices(current => decision === 'reviewing'
        ? current.map(item => item.id === notice.id ? { ...item, status: 'reviewing' } : item)
        : current.filter(item => item.id !== notice.id));
    } catch (err) {
      setCopyrightNoticeError(err.message || 'The copyright notice decision could not be saved.');
    } finally { setCopyrightNoticeBusy(''); }
  }

  async function reviewPaymentException(eventId) {
    const note = (paymentReviewNotes[eventId] || '').trim();
    if (note.length < 5) {
      setPaymentExceptionsError('Add a review note of at least 5 characters.');
      return;
    }
    setPaymentExceptionsError('');
    setPaymentReviewBusy(eventId);
    try {
      await apiRequest(`/api/admin/payments/exceptions/${eventId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ note, exceptionType: paymentExceptions.find(item => item.id === eventId)?.exception_type || 'webhook' }),
      });
      setPaymentExceptions(current => current.map(item =>
        item.id === eventId ? { ...item, review_note: note, reviewed_at: new Date().toISOString() } : item
      ));
      setPaymentReviewNotes(current => ({ ...current, [eventId]: '' }));
    } catch (err) {
      setPaymentExceptionsError(err.message || 'The payment exception review could not be recorded.');
    } finally {
      setPaymentReviewBusy('');
    }
  }


  async function approveCreatorPayout(payoutId) {
    const reason = (payoutApprovalReasons[payoutId] || '').trim();
    if (reason.length < 5) {
      setPayoutQueueError('Add an approval reason of at least 5 characters.');
      return;
    }
    setPayoutQueueError('');
    setPayoutQueueBusy(payoutId);
    try {
      const result = await apiRequest('/api/admin/payouts/' + payoutId + '/approve', {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      });
      setPayoutQueue(current => current.map(item => item.id === payoutId ? { ...item, status: result.payout.status } : item));
      setPayoutApprovalReasons(current => ({ ...current, [payoutId]: '' }));
    } catch (err) {
      setPayoutQueueError(err.message || 'Payout approval failed.');
    } finally { setPayoutQueueBusy(''); }
  }

  async function sendCreatorPayout(payoutId) {
    if (!window.confirm('Submit this approved creator payout to Paystack? This can initiate a real transfer if live payout controls are enabled.')) return;
    setPayoutQueueError('');
    setPayoutQueueBusy(payoutId);
    try {
      const result = await apiRequest('/api/admin/payouts/' + payoutId + '/send', { method: 'POST' });
      if (result.initiated) {
        setPayoutQueue(current => current.map(item => item.id === payoutId ? { ...item, status: 'processing' } : item));
      }
    } catch (err) {
      setPayoutQueueError(err.message || 'The Paystack transfer could not be started.');
    } finally { setPayoutQueueBusy(''); }
  }

  async function signOut() {
    await authClient?.signOut();
    window.location.assign('/');
  }

  if (status === 'loading') return <main id="main-content" tabIndex="-1" className="workspace-loading">{t('admin.loadingSecureWorkspace')}</main>;
  if (status === 'forbidden') return <main id="main-content" tabIndex="-1" className="workspace-message"><ShieldCheck size={32}/><h1>{t('admin.accessRequired')}</h1><p>{t('admin.accessRequiredDesc')}</p><Link to="/">{t('admin.returnHome')}</Link></main>;
  if (status === 'error') return <main id="main-content" tabIndex="-1" className="workspace-message"><h1>{t('admin.workspaceUnavailable')}</h1><p>{error}</p><button className="button button-primary" onClick={() => window.location.reload()} >{t('admin.tryAgain')}</button></main>;

  const metrics = data.metrics || {};
  const permissions = data.permissions || [];
  const canSeeCreatorMetrics = permissions.includes('creators.review') || permissions.includes('analytics.platform.read');
  const canSeeProductMetrics = permissions.includes('products.moderate') || permissions.includes('analytics.platform.read');
  const canSeeOrders = permissions.includes('orders.read') || permissions.includes('analytics.platform.read');
  const canSeeFinance = permissions.includes('finance.read');
  const canManagePayouts = permissions.includes('payouts.manage');
  const canSeePayments = permissions.includes('payments.read') || canSeeFinance;
  const canReviewPaymentExceptions = permissions.includes('payments.reconcile');
  const canSeeSupport = permissions.includes('support.manage');
  const canManagePrivacy = permissions.includes('privacy.manage');
  const canSeeAudit = permissions.includes('audit.read');

  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/">HOW TO<span>?</span></Link><span className="workspace-kicker">{t('admin.administration')}</span><nav aria-label="Workspace navigation"><LanguageSwitcher/><Link to="/notifications"><Bell size={17}/> {t('nav.notifications')}</Link><a className="active" href="#overview"><LayoutDashboard size={17}/> {t('workspace.overview')}</a>{permissions.includes('creators.review') && <a href="#creator-review"><Users size={17}/> {t('workspace.creators')}</a>}{permissions.includes('platform.settings.manage') && <><a href="/admin/settings"><Settings size={17}/> {t('workspace.platformSettings')}</a><a href="/admin/legal-documents"><ShieldCheck size={17}/> {t('workspace.legalDocuments')}</a></>}{permissions.includes('products.moderate') && <><a href="#product-translations">{t('admin.translationQueue')}</a><a href="#product-review"><BookOpen size={17}/> {t('workspace.contentReview')}</a><a href="#moderation-reports"><ShieldCheck size={17}/> {t('workspace.trustSafety')}</a><a href="#copyright-notices"><ShieldCheck size={17}/> {t('workspace.copyright')}</a></>}{permissions.includes('company_products.manage') && <a href="#company-products"><BookOpen size={17}/> {t('workspace.companyProducts')}</a>}{permissions.includes('orders.read') && <a href="#orders"><CreditCard size={17}/> {t('workspace.orders')}</a>}{canReviewPaymentExceptions && <a href="#payment-exceptions"><CreditCard size={17}/> {t('workspace.paymentExceptions')}</a>}{canSeeFinance && <a href="#financials"><CreditCard size={17}/> {t('workspace.finance')}</a>}{canManagePayouts && <a href="#creator-payouts"><CreditCard size={17}/> {t('workspace.creatorPayouts')}</a>}{permissions.includes('orders.read') && <a href="/admin/orders">{t('admin.orderOperations')}</a>}{permissions.includes('audit.read') && <a href="/admin/audit-logs">{t('admin.auditHistory')}</a>}{permissions.includes('products.moderate') && <a href="/admin/product-requests">{t('admin.productRequests')}</a>}{permissions.includes('analytics.platform.read') && <a href="/admin/analytics">{t('admin.platformAnalytics')}</a>}{permissions.includes('jobs.manage') && <a href="/admin/jobs">{t('admin.backgroundJobs')}</a>}{permissions.includes('users.read') && <a href="/admin/users">{t('admin.userAdministration')}</a>}{canSeeSupport && <a href="/admin/support"><Headset size={17}/> {t('admin.supportTickets')}</a>}{canManagePrivacy && <a href="/admin/privacy"><ShieldCheck size={17}/> {t('privacyAdmin.title')}</a>}{canSeeAudit && <a href="#audit"><Activity size={17}/> {t('admin.auditTrail')}</a>}</nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> {t('workspace.signOut')}</button></aside>
    <main className="workspace-main" id="main-content" tabIndex="-1">
      <header className="workspace-topbar" id="overview"><div><span className="workspace-kicker">{t('admin.platformOperations')}</span><h1>{t('admin.overviewTitle')}</h1><p>{t('admin.operationalData')}</p>{data.generatedAt && <small className="workspace-updated">{t('admin.lastUpdated')} {new Date(data.generatedAt).toLocaleString(locale, { timeZone: timezone })}</small>}</div><div className="workspace-topbar-actions"><span className="workspace-live">{t('admin.databaseBacked')}</span><button className="workspace-refresh" type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={refreshing}>{refreshing ? t('admin.refreshing') : t('admin.refreshData')}</button></div></header>
      <section className="workspace-metrics">
        {canSeeCreatorMetrics && <Metric icon={Users} title="Creator accounts" value={count(metrics.creators)} detail="Across all application statuses"/>}
        {canSeeProductMetrics && <Metric icon={BookOpen} title="Tutorial products" value={count(metrics.products)} detail="Across moderation and publishing"/>}
        {canSeeOrders && <Metric icon={CreditCard} title="Orders" value={count(metrics.orders)} detail="Across all order statuses"/>}
        {canSeeSupport && <Metric icon={Headset} title="Support tickets" value={count(metrics.supportTickets)} detail="Across all ticket statuses"/>}
      </section>
      {canSeeFinance && <FinancialAnalytics financial={metrics.financial} payouts={metrics.payouts} />}
      {canManagePayouts && <article className="workspace-panel" id="creator-payouts">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.payoutKicker')}</span><h2>{t('admin.payoutApprovals')}</h2></div><strong>{payoutQueue.filter(item => ['requested', 'approved', 'failed'].includes(item.status)).length} {t('admin.requiringAction')}</strong></div>
        {payoutQueueError && <p className="workspace-feedback error" role="alert">{payoutQueueError}</p>}
        {payoutQueue.length ? payoutQueue.map(item => <div className="workspace-application" key={item.id}>
          <div className="workspace-data-row"><span><strong>{item.creator_name || 'Creator'}</strong><small>{item.request_type.replaceAll('_', ' ')} · {item.payout_reference}</small></span><strong>{money(item.amount_minor, item.currency_code)} {item.currency_code}</strong></div>
          <div className="workspace-data-row"><span>{t('admin.payoutStatus')}</span><strong>{label(item.status)}</strong></div>
          {item.provider_reference && <p className="workspace-muted">Provider reference: {item.provider_reference}</p>}
          {item.failure_reason && <p className="workspace-feedback error" role="alert">{item.failure_reason}</p>}
          {['requested', 'failed'].includes(item.status) && <>
            <label className="workspace-kicker" htmlFor={'payout-reason-' + item.id}>{t('admin.approvalReason')}</label>
            <textarea id={'payout-reason-' + item.id} rows="2" maxLength="1000" value={payoutApprovalReasons[item.id] || ''} onChange={event => setPayoutApprovalReasons(current => ({ ...current, [item.id]: event.target.value }))} placeholder={t('admin.approvalPlaceholder')}/>
            <button type="button" className="button button-secondary" disabled={Boolean(payoutQueueBusy)} onClick={() => approveCreatorPayout(item.id)}>{payoutQueueBusy === item.id ? t('admin.approving') : t('admin.approvePayout')}</button>
          </>}
          {item.status === 'approved' && <button type="button" className="button button-primary" disabled={Boolean(payoutQueueBusy)} onClick={() => sendCreatorPayout(item.id)}>{payoutQueueBusy === item.id ? t('admin.submitting') : t('admin.submitToPaystack')}</button>}
        </div>) : <p className="workspace-empty">{t('admin.noPayoutRequests')}</p>}
        <p className="workspace-muted">{t('admin.payoutDisabledNote')}</p>
      </article>}

      {permissions.includes('company_products.manage') && <section className="workspace-panel tutorial-create-panel" id="company-products">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.companyCatalogueKicker')}</span><h2>{t('admin.myCompanyProducts')}</h2></div><strong>{companyProducts.length} {t('admin.draftsProducts')}</strong></div>
        <p className="workspace-empty">{t('admin.companyCatalogueIntro')}</p>
        {companyError && <p className="workspace-feedback error" role="alert">{companyError}</p>}
        {companyNotice && <p className="workspace-feedback success" role="status">{companyNotice}</p>}
        <h3>{t('admin.createCompanyProduct')}</h3>
        <form className="tutorial-form" onSubmit={createCompanyProduct}>
          <label htmlFor="company-product-title">{t('admin.productTitle')}</label>
          <input id="company-product-title" value={companyTitle} onChange={event => setCompanyTitle(event.target.value)} minLength={4} maxLength={220} required placeholder={t('admin.companyProductPlaceholderTitle')}/>
          <label htmlFor="company-product-short">{t('admin.shortDescription')}</label>
          <input id="company-product-short" value={companyShortDescription} onChange={event => setCompanyShortDescription(event.target.value)} maxLength={500} placeholder={t('admin.companyProductShortPlaceholder')}/>
          <label htmlFor="company-product-description">{t('admin.fullDescription')}</label>
          <textarea id="company-product-description" rows="4" maxLength={20000} value={companyDescription} onChange={event => setCompanyDescription(event.target.value)} placeholder={t('admin.companyProductDescriptionPlaceholder')}/>
          <label htmlFor="company-product-category">{t('admin.category')}</label>
          <select id="company-product-category" value={companyCategoryId} onChange={event => setCompanyCategoryId(event.target.value)}><option value="">{t('admin.chooseCategory')}</option>{companyCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          <label htmlFor="company-product-language">{t('creator.contentLanguage')}</label>
          <select id="company-product-language" value={companyLanguage} onChange={event => setCompanyLanguage(event.target.value)} required>
            {companyLanguageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}
          </select>
          <p className="field-hint">{t('creator.contentLanguageHint')}</p>
          <label htmlFor="company-product-currency">{t('admin.currencyCode')} (ISO 4217)</label>
          <input id="company-product-currency" value={companyCurrency} onChange={event => setCompanyCurrency(event.target.value.toUpperCase())} maxLength={3} minLength={3} required/>
          <label htmlFor="company-product-free"><input id="company-product-free" type="checkbox" checked={companyIsFree} onChange={event => setCompanyIsFree(event.target.checked)}/> {t('admin.companyProductFree')}</label>
          {!companyIsFree && <><label htmlFor="company-product-price">{t('admin.priceMinor')} (smallest unit, e.g. USD cents)</label><input id="company-product-price" type="number" min="1" step="1" value={companyPriceMinor} onChange={event => setCompanyPriceMinor(event.target.value)} required/></>}
          <button className="button button-primary" type="submit" disabled={companyBusy}>{companyBusy ? t('admin.saving') : t('admin.createCompanyProductDraft')}</button>
        </form>
        <div className="tutorial-list-panel">
          <h3>{t('admin.companyCatalogue')}</h3>
          {companyProducts.length ? <div className="tutorial-list">{companyProducts.map(product => <button type="button" key={product.id} className={selectedCompanyProduct === product.id ? 'tutorial-list-item selected' : 'tutorial-list-item'} onClick={() => setSelectedCompanyProduct(product.id)}>
            <span><strong>{product.title}</strong><small>{product.lesson_count || 0} lessons · {product.currency_code || 'USD'} {product.is_free ? 'Free' : product.price_minor} · {product.publication_status || 'draft'}</small></span>
            <span className="tutorial-state">{product.version_status || 'draft'}</span>
          </button>)}</div> : <p className="workspace-empty">{t('admin.noCompanyProducts')}</p>}
        </div>
        {selectedCompanyProduct && <div className="tutorial-form" style={{ marginTop: 20 }}>
          <h3>{t('admin.productCoverImage')}</h3>
          {companyProducts.find(product => product.id === selectedCompanyProduct)?.cover_image_url
            ? <img src={companyProducts.find(product => product.id === selectedCompanyProduct).cover_image_url} alt="Selected product cover preview" style={{ display: 'block', width: '100%', maxWidth: 480, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 12, marginBottom: 12 }}/>
            : <p className="workspace-empty">{t('admin.noCoverImage')}</p>}
          <label htmlFor="company-product-cover">{t('admin.uploadCoverRequirements')}</label>
          <input id="company-product-cover" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCompanyCover} disabled={companyCoverBusy}/>
          {companyCoverBusy && <p role="status">{t('admin.uploadingOptimizingCover')}</p>}
          <small>{t('admin.coverImageDimensions')}</small>
        </div>}
        {selectedCompanyProduct && <div className="workspace-panel" style={{ marginTop: 20 }}>
          <span className="workspace-kicker">{t('creatorTutorials.translationWorkspace')}</span>
          <h3>{t('creatorTutorials.translationWorkspace')}</h3>
          <p className="workspace-footnote">{t('creatorTutorials.translationIntro')}</p>
          {companyTranslationError && <p className="workspace-feedback error" role="alert">{companyTranslationError}</p>}
          {companyTranslationNotice && <p className="workspace-feedback success" role="status">{companyTranslationNotice}</p>}
          {companyTranslationRows.map(row => <div className="workspace-data-row" key={row.id}><span><strong>{row.native_name} · {row.language_name}</strong><small>{row.status === 'approved' ? t('creatorTutorials.translationApproved') : row.status === 'rejected' ? t('creatorTutorials.translationRejected') : t('creatorTutorials.translationPending')}</small></span>{row.moderation_notes && <small>{row.moderation_notes}</small>}</div>)}
          <form className="tutorial-form" onSubmit={submitCompanyTranslation}>
            <label htmlFor="company-translation-locale">{t('creatorTutorials.translationLanguage')}</label>
            <select id="company-translation-locale" value={companyTranslationLocale} onChange={event => selectCompanyTranslationLocale(event.target.value)} required>{companyLanguageOptions.filter(option => option.locale_code !== companyProducts.find(item => item.id === selectedCompanyProduct)?.language_code).map(option => <option key={option.locale_code} value={option.locale_code}>{option.native_name} · {option.language_name}</option>)}</select>
            <label htmlFor="company-translation-title">{t('creatorTutorials.translationTitle')}</label>
            <input id="company-translation-title" value={companyTranslationForm.title} onChange={event => setCompanyTranslationForm(current => ({ ...current, title: event.target.value }))} minLength={4} maxLength={220} required/>
            <label htmlFor="company-translation-short">{t('creatorTutorials.translationShortDescription')}</label>
            <input id="company-translation-short" value={companyTranslationForm.shortDescription} onChange={event => setCompanyTranslationForm(current => ({ ...current, shortDescription: event.target.value }))} maxLength={500}/>
            <label htmlFor="company-translation-description">{t('creatorTutorials.translationDescription')}</label>
            <textarea id="company-translation-description" value={companyTranslationForm.description} onChange={event => setCompanyTranslationForm(current => ({ ...current, description: event.target.value }))} rows={5} minLength={40} maxLength={20000} required/>
            <button className="button button-primary" type="submit" disabled={companyTranslationBusy || !companyTranslationLocale}>{companyTranslationBusy ? t('creatorTutorials.translationSaving') : t('creatorTutorials.translationSubmit')}</button>
          </form>
        </div>}
        {selectedCompanyProduct && <CompanyProductEditor
          key={selectedCompanyProduct}
          productId={selectedCompanyProduct}
          categories={companyCategories}
          onSaved={(product, lessonCount) => setCompanyProducts(current => current.map(item => item.id === selectedCompanyProduct
            ? { ...item, ...(product || {}), lesson_count: lessonCount }
            : item))}
        />}
      </section>}
      <section className="workspace-grid">
        {canSeeCreatorMetrics &&         <article className="workspace-panel" id="creators"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.creatorOperations')}</span><h2>{t('admin.creatorApplications')}</h2></div></div>{(metrics.creators || []).length ? metrics.creators.map(row => <div className="workspace-data-row" key={row.status}><span>{label(row.status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">{t('admin.noCreatorRecords')}</p>}</article>}
        {permissions.includes('creators.review') && <article className="workspace-panel" id="creator-review">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.reviewWorkflow')}</span><h2>{t('admin.applicationsAwaitingReview')}</h2></div><strong>{applications.filter(item => item.status === 'pending').length} {t('admin.pendingCount')}</strong></div>
          {reviewError && <p className="workspace-empty" role="alert">{reviewError}</p>}
          {applications.filter(item => item.status === 'pending').length === 0
            ? <p className="workspace-empty">{t('admin.noApplicationsAwaiting')}</p>
            : applications.filter(item => item.status === 'pending').map(application => <div className="workspace-application" key={application.id}>
              <div className="workspace-data-row"><span><strong>{application.public_name}</strong><small>{application.email} · {application.country_code || 'Country not provided'}</small></span><small>{new Date(application.created_at).toLocaleDateString(locale, { timeZone: timezone })}</small></div>
              {application.biography && <p>{application.biography}</p>}
              <label className="workspace-kicker" htmlFor={`review-note-${application.id}`}>{t('admin.reviewNoteRejectionReason')}</label>
              <textarea id={`review-note-${application.id}`} rows="2" maxLength="2000" value={reviewNotes[application.id] || ''} onChange={event => setReviewNotes(current => ({ ...current, [application.id]: event.target.value }))} placeholder={t('admin.rejectApplicationPlaceholder')} />
              <div className="workspace-review-actions">
                <button className="button button-primary" disabled={Boolean(reviewBusy)} onClick={() => reviewApplication(application.id, 'approved')}>{reviewBusy === application.id ? 'Saving…' : 'Approve creator'}</button>
                <button className="button button-secondary" disabled={Boolean(reviewBusy)} onClick={() => reviewApplication(application.id, 'rejected')}>{t('admin.rejectApplication')}</button>
              </div>
            </div>)}
          {permissions.includes('creators.suspend') && applications.filter(item => ['approved', 'suspended'].includes(item.status)).length > 0 && <section className="creator-access-management" aria-label={t('admin.approvedCreatorsAccess')}>
            <h3>{t('admin.approvedCreatorsAccess')}</h3>
            {applications.filter(item => ['approved', 'suspended'].includes(item.status)).map(application => <div className="workspace-application" key={application.id}>
              <div className="workspace-data-row"><span><strong>{application.public_name}</strong><small>{application.email}</small></span><span>{label(application.status)}</span></div>
              {application.status === 'suspended' && application.suspension_reason && <p><strong>{t('admin.suspensionReason')}</strong> {application.suspension_reason}</p>}
              <label className="workspace-kicker" htmlFor={`creator-status-note-${application.id}`}>{application.status === 'approved' ? 'Reason for suspension' : 'Reinstatement note (optional)'}</label>
              <textarea id={`creator-status-note-${application.id}`} rows="2" maxLength="2000" value={creatorStatusNotes[application.id] || ''} onChange={event => setCreatorStatusNotes(current => ({ ...current, [application.id]: event.target.value }))} placeholder={application.status === 'approved' ? 'Required before suspending this creator.' : 'Optional internal note.'}/>
              {application.status === 'approved'
                ? <button className="button button-secondary" type="button" disabled={Boolean(creatorStatusBusy)} onClick={() => changeCreatorStatus(application.id, 'suspend')}>{creatorStatusBusy === application.id ? 'Saving…' : 'Suspend creator'}</button>
                : <button className="button button-primary" type="button" disabled={Boolean(creatorStatusBusy)} onClick={() => changeCreatorStatus(application.id, 'reinstate')}>{creatorStatusBusy === application.id ? 'Saving…' : 'Reinstate creator'}</button>}
            </div>)}
          </section>}
        </article>}
        {permissions.includes('products.moderate') && <article className="workspace-panel" id="product-review">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.contentReview')}</span><h2>{t('admin.submittedTutorials')}</h2></div><strong>{productApplications.length} {t('admin.tutorialsAwaitingReview')}</strong></div>
          {productReviewError && <p className="workspace-empty" role="alert">{productReviewError}</p>}
          {productApplications.length ? productApplications.map(product => <div className="workspace-application" key={product.id}>
            <div className="workspace-data-row"><span><strong>{product.title}</strong><small>{product.creator_name} · {product.creator_email}</small></span><small>{product.lesson_count} lessons</small></div>
            {product.short_description && <p>{product.short_description}</p>}
            {product.description && <details><summary>{t('admin.readFullDescription')}</summary><p>{product.description}</p></details>}
            <small className="workspace-muted">Version {product.major_version}.{product.minor_version}.{product.patch_version} · Submitted {product.submitted_at ? new Date(product.submitted_at).toLocaleString(locale, { timeZone: timezone }) : 'date unavailable'}</small>
            <label className="workspace-kicker" htmlFor={`product-review-note-${product.id}`}>{t('admin.reviewFeedback')}</label>
            <textarea id={`product-review-note-${product.id}`} rows="2" maxLength="2000" value={productReviewNotes[product.id] || ''} onChange={event => setProductReviewNotes(current => ({ ...current, [product.id]: event.target.value }))} placeholder={t('admin.rejectApplicationPlaceholder')} />
            <div className="workspace-review-actions">
              <button className="button button-primary" disabled={Boolean(productReviewBusy)} onClick={() => reviewProduct(product.id, 'approved')}>{productReviewBusy === product.id ? 'Saving…' : 'Approve tutorial'}</button>
              <button className="button button-secondary" disabled={Boolean(productReviewBusy)} onClick={() => reviewProduct(product.id, 'rejected')}>{t('admin.returnForChanges')}</button>
            </div>
          </div>) : <p className="workspace-empty">{t('admin.noTutorialsAwaiting')}</p>}
        </article>}
        {permissions.includes('products.moderate') && <article className="workspace-panel" id="product-translations">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.translationQueue')}</span><h2>{t('admin.translationQueue')}</h2></div><strong>{translationApplications.length} {t('admin.translationAwaiting')}</strong></div>
          <p className="workspace-footnote">{t('admin.translationQueueIntro')}</p>
          {translationReviewError && <p className="workspace-feedback error" role="alert">{translationReviewError}</p>}
          {translationApplications.length ? translationApplications.map(item => <div className="workspace-application" key={item.id}>
            <div className="workspace-data-row"><span><strong>{item.draft_title}</strong><small>{item.owner_type === 'creator' ? item.creator_name : 'YB TECH COMPANY'} · {item.native_name} · {item.language_name}</small></span><small>{t('admin.translationSubmittedAt')} {item.submitted_at ? new Date(item.submitted_at).toLocaleString(locale, { timeZone: timezone }) : '—'}</small></div>
            <p><strong>{t('admin.translationOriginal')} ({String(item.original_language || '').toUpperCase()}):</strong> {item.original_title}</p>
            {item.draft_short_description && <p>{item.draft_short_description}</p>}
            <details><summary>{t('admin.translationLocale')}</summary><p>{item.draft_description}</p></details>
            <label className="workspace-kicker" htmlFor={'translation-review-note-' + item.id}>{t('admin.translationReviewNotes')}</label>
            <textarea id={'translation-review-note-' + item.id} rows="2" maxLength="2000" value={translationReviewNotes[item.id] || ''} onChange={event => setTranslationReviewNotes(current => ({ ...current, [item.id]: event.target.value }))} placeholder={t('admin.translationRejectPlaceholder')}/>
            <div className="workspace-review-actions">
              <button className="button button-primary" type="button" disabled={Boolean(translationReviewBusy)} onClick={() => reviewProductTranslation(item.id, 'approved')}>{translationReviewBusy === item.id ? t('admin.translationSaving') : t('admin.translationApprove')}</button>
              <button className="button button-secondary" type="button" disabled={Boolean(translationReviewBusy)} onClick={() => reviewProductTranslation(item.id, 'rejected')}>{t('admin.translationReject')}</button>
            </div>
          </div>) : <p className="workspace-empty">{t('admin.translationQueueEmpty')}</p>}
        </article>}
        {permissions.includes('products.moderate') && <article className="workspace-panel" id="moderation-reports">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.trustSafety')}</span><h2>{t('admin.productCreatorReviewReports')}</h2></div><strong>{moderationReports.length} {t('admin.openReports')}</strong></div>
          <p className="workspace-footnote">{t('admin.reportReviewIntro')}</p>
          {moderationReportError && <p className="workspace-feedback error" role="alert">{moderationReportError}</p>}
          {moderationReports.length ? moderationReports.map(report => {
            const key = report.report_type + ':' + report.id;
            return <div className="workspace-application" key={key}>
              <div className="workspace-data-row"><span><strong>{label(report.target_type)} report · {label(report.reason)}</strong><small>{report.reporter_email || t('admin.verifiedCustomer')} · {new Date(report.created_at).toLocaleString(locale, { timeZone: timezone })}</small></span><strong>{label(report.status)}</strong></div>
              <p>{report.details || t('admin.noAdditionalDetails')}</p>
              <small className="workspace-muted">{t('admin.target')} {report.target_id} · {t('admin.reportType')} {report.report_type}</small>
              <label className="workspace-kicker" htmlFor={'moderation-report-note-' + key}>{t('admin.internalModerationReason')}</label>
              <textarea id={'moderation-report-note-' + key} rows="2" maxLength="2000" value={moderationReportNotes[key] || ''} onChange={event => setModerationReportNotes(current => ({ ...current, [key]: event.target.value }))} placeholder="Record the review and decision rationale." />
              <div className="workspace-review-actions">
                <button className="button button-secondary" type="button" disabled={Boolean(moderationReportBusy)} onClick={() => moderateReport(report, 'reviewing')}>{t('admin.assignReviewing')}</button>
                {report.report_type === 'review' || report.target_type !== 'creator'
                  ? <button className="button button-secondary" type="button" disabled={Boolean(moderationReportBusy)} onClick={() => moderateReport(report, 'hide_content')}>{t('admin.hideReportedContentResolve')}</button>
                  : <button className="button button-secondary" type="button" disabled={Boolean(moderationReportBusy)} onClick={() => moderateReport(report, 'suspend_creator')}>{t('admin.suspendCreatorResolve')}</button>}
                <button className="button button-primary" type="button" disabled={Boolean(moderationReportBusy)} onClick={() => moderateReport(report, 'resolved')}>{t('admin.resolveWithoutHiding')}</button>
                <button className="button button-secondary" type="button" disabled={Boolean(moderationReportBusy)} onClick={() => moderateReport(report, 'dismissed')}>{t('admin.dismissReport')}</button>
              </div>
            </div>;
          }) : <p className="workspace-empty">{t('admin.noOpenReports')}</p>}
        </article>}
        {permissions.includes('products.moderate') && <article className="workspace-panel" id="copyright-notices">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.intellectualProperty')}</span><h2>{t('admin.copyrightNotices')}</h2></div><strong>{copyrightNotices.length} {t('admin.openNotices')}</strong></div>
          <p className="workspace-footnote">{t('admin.copyrightReviewIntro')}</p>
          {copyrightNoticeError && <p className="workspace-feedback error" role="alert">{copyrightNoticeError}</p>}
          {copyrightNotices.length ? copyrightNotices.map(notice => <div className="workspace-application" key={notice.id}>
            <div className="workspace-data-row"><span><strong>{notice.claimant_name} · {notice.rights_owner_name}</strong><small>{notice.claimant_email} · {t('admin.submitted')} {new Date(notice.created_at).toLocaleString(locale, { timeZone: timezone })}</small></span><strong>{label(notice.status)}</strong></div>
            <p><strong>{t('admin.originalWork')}</strong> {notice.copyrighted_work_description}</p>
            <p><strong>{t('admin.reportedLocation')}</strong> <a href={notice.infringing_location_url} target="_blank" rel="noopener noreferrer">{notice.infringing_location_url}</a></p>
            <small className="workspace-muted">Target: {label(notice.target_type)} · {notice.target_id}</small>
            <label className="workspace-kicker" htmlFor={'copyright-decision-' + notice.id}>{t('admin.internalDecisionReason')}</label>
            <textarea id={'copyright-decision-' + notice.id} rows="2" maxLength="2000" value={copyrightNoticeNotes[notice.id] || ''} onChange={event => setCopyrightNoticeNotes(current => ({ ...current, [notice.id]: event.target.value }))} required />
            <div className="workspace-review-actions">
              <button className="button button-secondary" type="button" disabled={Boolean(copyrightNoticeBusy)} onClick={() => decideCopyrightNotice(notice, 'reviewing')}>{t('admin.continueReview')}</button>
              <button className="button button-primary" type="button" disabled={Boolean(copyrightNoticeBusy) || (notice.target_type === 'creator' && !permissions.includes('creators.suspend'))} onClick={() => decideCopyrightNotice(notice, 'takedown_issued')}>{t('admin.issueTakedown')}</button>
              <button className="button button-secondary" type="button" disabled={Boolean(copyrightNoticeBusy)} onClick={() => decideCopyrightNotice(notice, 'rejected')}>{t('admin.rejectNotice')}</button>
            </div>
          </div>) : <p className="workspace-empty">{t('admin.noCopyrightNotices')}</p>}
        </article>}
        {canSeeProductMetrics && <article className="workspace-panel" id="products"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.catalogueHealth')}</span><h2>{t('admin.contentModeration')}</h2></div></div>{(metrics.products || []).length ? metrics.products.map((row,i) => <div className="workspace-data-row" key={row.moderation_status + row.publication_status + i}><span>{label(row.moderation_status)} · {label(row.publication_status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">{t('admin.noProductsSubmitted')}</p>}</article>}
        {canSeePayments && <article className="workspace-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.paymentOperations')}</span><h2>{t('admin.paymentActivity')}</h2></div></div>{(metrics.payments || []).length ? metrics.payments.map((row,i) => <div className="workspace-data-row" key={row.status + row.currency_code + i}><span>{label(row.status)} · {row.currency_code}</span><strong>{row.count} · {money(row.amount_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">{t('admin.noPaymentRecords')}</p>}</article>}
        {canReviewPaymentExceptions && <article className="workspace-panel" id="payment-exceptions">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.financeOperations')}</span><h2>{t('admin.paymentReconciliationExceptions')}</h2></div><strong>{paymentExceptions.length} {t('admin.requiringAttention')}</strong></div>
          {paymentExceptionsError && <p className="workspace-feedback error" role="alert">{paymentExceptionsError}</p>}
          {paymentExceptions.length ? paymentExceptions.map(item => <div className="workspace-application" key={item.id}>
            <div className="workspace-data-row"><span><strong>{item.order_reference || item.provider_reference || t('admin.unmatchedProviderEvent')}</strong><small>{label(item.event_type)} · {label(item.processing_status)}</small></span><span>{label(item.verification_status || (item.exception_type === 'payment_initialization' ? t('admin.verificationPending') : t('admin.verificationFailed')))}</span></div>
            <div className="workspace-data-row"><span>{t('admin.paymentOrderState')}</span><strong>{label(item.payment_status || t('admin.notMatched'))} / {label(item.order_status || t('admin.notMatched'))}</strong></div>
            {item.total_minor && <div className="workspace-data-row"><span>{t('admin.orderAmount')}</span><strong>{money(item.total_minor, item.currency_code)}</strong></div>}
            {(item.fulfilment_error || item.last_error) && <p role="alert"><strong>{t('admin.recordedException')}</strong> {item.fulfilment_error || item.last_error}</p>}
            {item.review_note && <p><strong>{t('admin.previousReviewNote')}</strong> {item.review_note}</p>}
            <label className="workspace-kicker" htmlFor={`payment-review-${item.id}`}>{t('admin.internalReviewNote')}</label>
            <textarea id={`payment-review-${item.id}`} rows="2" maxLength="2000" value={paymentReviewNotes[item.id] || ''} onChange={event => setPaymentReviewNotes(current => ({ ...current, [item.id]: event.target.value }))} placeholder="Record what was checked and what follow-up is required."/>
            <button type="button" className="button button-secondary" disabled={Boolean(paymentReviewBusy)} onClick={() => reviewPaymentException(item.id)}>{paymentReviewBusy === item.id ? t('admin.savingReview') : t('admin.recordReviewNote')}</button>
            <small className="workspace-muted">{t('admin.reviewNoteDisclosure')}</small>
          </div>) : <p className="workspace-empty">{t('admin.noPaymentExceptions')}</p>}
        </article>}
        
        {canSeeSupport && <article className="workspace-panel" id="support"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.customerCare')}</span><h2>{t('admin.supportWorkload')}</h2></div></div>{(metrics.supportTickets || []).length ? metrics.supportTickets.map((row,i) => <div className="workspace-data-row" key={row.status + row.priority + i}><span>{label(row.status)} · {label(row.priority)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">{t('admin.noSupportTickets')}</p>}</article>}
        {permissions.includes('orders.read') && <article className="workspace-panel" id="orders"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.commerce')}</span><h2>{t('admin.recentOrders')}</h2></div></div>{(data.recentOrders || []).length ? data.recentOrders.map(order => <div className="workspace-data-row" key={order.id}><span><strong>{order.order_reference}</strong><small>{order.customer_email} · {label(order.status)}</small></span><strong>{order.currency_code} {money(order.total_minor, order.currency_code)}</strong></div>) : <p className="workspace-empty">{t('admin.noOrdersPlaced')}</p>}</article>}
        {canSeeAudit && <article className="workspace-panel" id="audit"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t('admin.governance')}</span><h2>{t('admin.recentAuditActivity')}</h2></div></div>{(data.recentAuditEvents || []).length ? data.recentAuditEvents.map(event => <div className="workspace-data-row" key={event.id}><span><strong>{label(event.action)}</strong><small>{event.actor_name || 'System'} · {event.entity_type}</small></span><small>{new Date(event.created_at).toLocaleString(locale, { timeZone: timezone })}</small></div>) : <p className="workspace-empty">{t('admin.noAuditEvents')}</p>}</article>}
      </section>
      <p className="workspace-footnote">{t('admin.sensitiveOperationsNote')}</p>
    </main>
  </div>;
}
