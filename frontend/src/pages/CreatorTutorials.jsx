import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Plus, Save, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMinorAmount } from '../lib/money';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

export default function CreatorTutorials() {
  const { t } = useLanguage();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [languageOptions, setLanguageOptions] = useState([]);
  const [languageCode, setLanguageCode] = useState('en');
  const [selectedId, setSelectedId] = useState('');
  const [lessons, setLessons] = useState([]);
  const [versions, setVersions] = useState([]);
  const [translationRows, setTranslationRows] = useState([]);
  const [translationLocale, setTranslationLocale] = useState('');
  const [translationForm, setTranslationForm] = useState({ title: '', shortDescription: '', description: '' });
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [translationNotice, setTranslationNotice] = useState('');
  const [pricing, setPricing] = useState({ currencyCode: 'USD', priceMinor: '0', isFree: true });
  const [pricingBusy, setPricingBusy] = useState(false);
  const [versionForm, setVersionForm] = useState({ id: '', semantic: '', releaseNotes: '' });
  const [versionBusy, setVersionBusy] = useState(false);
  const [lessonMedia, setLessonMedia] = useState({});
  const [mediaBusy, setMediaBusy] = useState('');
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonIntroduction, setLessonIntroduction] = useState('');
  const [lessonContent, setLessonContent] = useState('');
  const [editingLesson, setEditingLesson] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);

  async function loadProducts() {
    const result = await apiRequest('/api/creators/tutorials');
    setProducts(result.products || []);
    if (!selectedId && result.products?.length) setSelectedId(result.products[0].id);
  }

  async function loadLessons(productId) {
    if (!productId) { setLessons([]); return; }
    const result = await apiRequest(`/api/creators/tutorials/${productId}/lessons`);
    const nextLessons = result.lessons || [];
    setLessons(nextLessons);
    const mediaEntries = await Promise.all(nextLessons.map(async lesson => {
      try {
        const response = await apiRequest(`/api/creators/tutorials/${productId}/lessons/${lesson.id}/media`);
        return [lesson.id, response.media || []];
      } catch { return [lesson.id, []]; }
    }));
    setLessonMedia(Object.fromEntries(mediaEntries));
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest('/api/creators/tutorials'),
      apiRequest('/api/creators/tutorials/categories'),
      apiRequest('/api/catalogue/languages'),
    ]).then(([tutorialResult, categoryResult, languageResult]) => {
      if (!active) return;
      setProducts(tutorialResult.products || []);
      setCategories(categoryResult.categories || []);
      setLanguageOptions(languageResult.languages || []);
      if (tutorialResult.products?.length) setSelectedId(tutorialResult.products[0].id);
      setLoading(false);
    }).catch(err => {
      if (active) { setError(err.message || t('creatorTutorials.loadError')); setLoading(false); }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!selectedId) { setLessons([]); return () => { active = false; }; }
    Promise.all([
      apiRequest(`/api/creators/tutorials/${selectedId}/lessons`),
      apiRequest(`/api/creators/tutorials/${selectedId}/versions`),
    ]).then(([lessonResult, versionResult]) => {
      if (!active) return;
      setLessons(lessonResult.lessons || []);
      setVersions(versionResult.versions || []);
      const selected = (versionResult.versions || []).find(version => version.status === 'draft') || versionResult.versions?.[0];
      if (selected) setPricing({ currencyCode: selected.currency_code || 'USD', priceMinor: String(selected.price_minor ?? 0), isFree: Boolean(selected.is_free) });
    }).catch(err => { if (active) setError(err.message || t('creatorTutorials.lessonsError')); });
    return () => { active = false; };
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      setTranslationRows([]);
      setTranslationLocale('');
      setTranslationForm({ title: '', shortDescription: '', description: '' });
      return () => { active = false; };
    }
    apiRequest('/api/creators/tutorials/' + selectedId + '/translations')
      .then(result => {
        if (!active) return;
        const rows = result.translations || [];
        const options = languageOptions.filter(option => option.locale_code !== result.originalLanguage);
        const nextLocale = options.some(option => option.locale_code === translationLocale) ? translationLocale : (options[0]?.locale_code || '');
        const selected = rows.find(row => row.locale_code === nextLocale);
        setTranslationRows(rows);
        setTranslationLocale(nextLocale);
        setTranslationForm({
          title: selected?.draft_title || selected?.approved_title || '',
          shortDescription: selected?.draft_short_description || selected?.approved_short_description || '',
          description: selected?.draft_description || selected?.approved_description || '',
        });
        setTranslationError('');
      })
      .catch(err => { if (active) setTranslationError(err.message || t('creatorTutorials.translationLoadError')); });
    return () => { active = false; };
  }, [selectedId, languageOptions]);

  function selectTranslationLocale(nextLocale) {
    const selected = translationRows.find(row => row.locale_code === nextLocale);
    setTranslationLocale(nextLocale);
    setTranslationForm({
      title: selected?.draft_title || selected?.approved_title || '',
      shortDescription: selected?.draft_short_description || selected?.approved_short_description || '',
      description: selected?.draft_description || selected?.approved_description || '',
    });
  }

  async function submitTranslation(event) {
    event.preventDefault();
    if (!selectedId || !translationLocale) return;
    setTranslationBusy(true); setTranslationError(''); setTranslationNotice('');
    try {
      await apiRequest('/api/creators/tutorials/' + selectedId + '/translations', { method: 'PUT', body: JSON.stringify({ localeCode: translationLocale, ...translationForm }) });
      const refreshed = await apiRequest('/api/creators/tutorials/' + selectedId + '/translations');
      setTranslationRows(refreshed.translations || []);
      setTranslationNotice(t('creatorTutorials.translationSubmitted'));
    } catch (err) { setTranslationError(err.message || t('creatorTutorials.translationSubmitError')); }
    finally { setTranslationBusy(false); }
  }
  async function createTutorial(event) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      const result = await apiRequest('/api/creators/tutorials', {
        method: 'POST',
        body: JSON.stringify({ title, shortDescription, description, categoryId: categoryId || null, languageCode }),
      });
      setProducts(current => [ { ...result.product, version_id: result.version.id, major_version: 1, minor_version: 0, patch_version: 0, version_status: 'draft', lesson_count: 0 }, ...current ]);
      setSelectedId(result.product.id);
      setTitle(''); setShortDescription(''); setDescription('');
      setNotice(t('creatorTutorials.tutorialDraftCreated'));
    } catch (err) { setError(err.message || t('creatorTutorials.tutorialCreateError')); }
    finally { setBusy(false); }
  }


  async function uploadCover(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError(t('creatorTutorials.coverInvalid'));
      return;
    }
    setError(''); setNotice(''); setCoverBusy(true);
    try {
      const result = await apiRequest(`/api/creators/tutorials/${selectedId}/cover-image`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      setProducts(current => current.map(product => product.id === selectedId
        ? { ...product, cover_image_url: result.coverImage.url }
        : product));
      setNotice(t('creatorTutorials.coverUploaded'));
    } catch (err) {
      setError(err.message || t('creatorTutorials.coverUploadError'));
    } finally {
      setCoverBusy(false);
    }
  }

  async function uploadLessonFile(lesson, file) {
    if (!file || !selectedId) return;
    const limits = { 'image/jpeg': 10, 'image/png': 10, 'image/webp': 10, 'video/mp4': 100, 'video/webm': 100, 'application/pdf': 20 };
    if (!limits[file.type] || file.size > limits[file.type] * 1024 * 1024) {
      setError(t('creatorTutorials.mediaInvalid'));
      return;
    }
    setError(''); setNotice(''); setMediaBusy(lesson.id);
    try {
      const result = await apiRequest(`/api/creators/tutorials/${selectedId}/lessons/${lesson.id}/media`, {
        method: 'POST',
        headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
        body: await file.arrayBuffer(),
      });
      setLessonMedia(current => ({ ...current, [lesson.id]: [...(current[lesson.id] || []), result.media] }));
      setNotice(t('creatorTutorials.mediaUploaded'));
    } catch (err) { setError(err.message || t('creatorTutorials.mediaUploadError')); }
    finally { setMediaBusy(''); }
  }

  async function removeLessonFile(lesson, media) {
    if (!window.confirm(t('creatorTutorials.removeFileConfirm'))) return;
    setMediaBusy(media.id); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/lessons/${lesson.id}/media/${media.id}`, { method: 'DELETE' });
      setLessonMedia(current => ({ ...current, [lesson.id]: (current[lesson.id] || []).filter(item => item.id !== media.id) }));
      setNotice(t('creatorTutorials.fileRemoved'));
    } catch (err) { setError(err.message || t('creatorTutorials.fileRemoveError')); }
    finally { setMediaBusy(''); }
  }

  async function savePricing(event) {
    event.preventDefault();
    setPricingBusy(true); setError(''); setNotice('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/pricing`, {
        method: 'PATCH',
        body: JSON.stringify({ currencyCode: pricing.currencyCode, priceMinor: Number(pricing.priceMinor), isFree: pricing.isFree }),
      });
      const refreshed = await apiRequest('/api/creators/tutorials');
      setProducts(refreshed.products || []);
      setNotice(t('creatorTutorials.pricingSaved'));
    } catch (err) { setError(err.message || t('creatorTutorials.pricingSaveError')); }
    finally { setPricingBusy(false); }
  }

  function editVersion(version) {
    setVersionForm({ id: version.id, semantic: `${version.major_version}.${version.minor_version}.${version.patch_version}`, releaseNotes: version.release_notes || '' });
  }

  async function saveVersion(event) {
    event.preventDefault();
    const parts = versionForm.semantic.trim().split('.');
    if (parts.length !== 3 || parts.some(part => !/^\\d+$/.test(part))) {
      setError(t('creatorTutorials.versionFormatError'));
      return;
    }
    setVersionBusy(true); setError(''); setNotice('');
    try {
      const [majorVersion, minorVersion, patchVersion] = parts.map(Number);
      const payload = { majorVersion, minorVersion, patchVersion, versionLabel: versionForm.semantic.trim(), releaseNotes: versionForm.releaseNotes };
      if (versionForm.id) {
        await apiRequest(`/api/creators/tutorials/${selectedId}/versions/${versionForm.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        const refreshed = await apiRequest(`/api/creators/tutorials/${selectedId}/versions`);
        setVersions(refreshed.versions || []);
        setVersionForm({ id: '', semantic: '', releaseNotes: '' });
        setNotice(t('creatorTutorials.versionSaved'));
      } else {
        await apiRequest(`/api/creators/tutorials/${selectedId}/versions`, { method: 'POST', body: JSON.stringify(payload) });
        window.location.reload();
      }
    } catch (err) { setError(err.message || t('creatorTutorials.versionSaveError')); }
    finally { setVersionBusy(false); }
  }

  async function publishVersion() {
    if (!window.confirm(t('creatorTutorials.publishConfirm'))) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/versions/${selectedProduct.version_id}/publish`, { method: 'POST' });
      window.location.reload();
    } catch (err) { setError(err.message || t('creatorTutorials.versionPublishError')); }
    finally { setBusy(false); }
  }

  async function unpublishTutorial() {
    if (!window.confirm(t('creatorTutorials.unpublishConfirm'))) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/unpublish`, { method: 'POST' });
      window.location.reload();
    } catch (err) { setError(err.message || t('creatorTutorials.tutorialUnpublishError')); }
    finally { setBusy(false); }
  }

  async function submitForReview() {
    if (!selectedId || !lessons.length) {
      setError(t('creatorTutorials.lessonRequired'));
      return;
    }
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await apiRequest(`/api/creators/tutorials/${selectedId}/submit`, { method: 'POST' });
      setProducts(current => current.map(product => product.id === selectedId
        ? { ...product, moderation_status: result.product.moderationStatus, version_status: result.product.versionStatus }
        : product
      ));
      setNotice(t('creatorTutorials.tutorialSubmitted'));
    } catch (err) {
      setError(err.message || t('creatorTutorials.tutorialSubmitError'));
    } finally {
      setBusy(false);
    }
  }

  async function saveLesson(event) {
    event.preventDefault();
    if (!selectedId) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const path = editingLesson
        ? `/api/creators/tutorials/${selectedId}/lessons/${editingLesson}`
        : `/api/creators/tutorials/${selectedId}/lessons`;
      await apiRequest(path, {
        method: editingLesson ? 'PATCH' : 'POST',
        body: JSON.stringify({ title: lessonTitle, introduction: lessonIntroduction, content: lessonContent }),
      });
      await loadLessons(selectedId);
      setLessonTitle(''); setLessonIntroduction(''); setLessonContent(''); setEditingLesson('');
      setNotice(editingLesson ? t('creatorTutorials.lessonChangesSaved') : t('creatorTutorials.lessonAdded'));
    } catch (err) { setError(err.message || t('creatorTutorials.lessonSaveError')); }
    finally { setBusy(false); }
  }

  function editLesson(lesson) {
    setEditingLesson(lesson.id);
    setLessonTitle(lesson.title);
    setLessonIntroduction(lesson.introduction || '');
    setLessonContent(lesson.content || '');
    document.getElementById('lesson-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const selectedProduct = products.find(product => product.id === selectedId);
  const canEditSelected = selectedProduct?.version_status === 'draft';

  if (loading) return <main id="main-content" tabIndex="-1" className="workspace-loading">{t('creatorTutorials.loading')}</main>;

  return <div className="workspace-shell">
    <aside className="workspace-sidebar">
      <Link className="workspace-brand" to="/">HOW TO<span>?</span></Link>
      <span className="workspace-kicker">{t('workspace.creatorStudio')}</span>
      <nav aria-label={t('creatorDash.workspaceNavigation')}><Link to="/creator/dashboard"><ArrowLeft size={17}/> {t('workspace.overview')}</Link><a className="active" href="#tutorials"><BookOpen size={17}/> {t('workspace.myTutorials')}</a></nav>
    </aside>
    <main id="main-content" tabIndex="-1" className="workspace-main creator-tutorials-main">
      <header className="workspace-topbar">
        <div><span className="workspace-kicker">{t('creatorTutorials.contentWorkspace')}</span><h1>{t('creatorTutorials.yourTutorials')}</h1><p>{t('creatorTutorials.tutorialIntro')}</p></div><LanguageSwitcher/>
        <Link className="button button-secondary" to="/creator/dashboard">{t('creatorTutorials.backOverview')}</Link>
      </header>
      <div className="workspace-notice"><ShieldCheck size={18}/><div><strong>{t('creatorTutorials.trustedPublishing')}</strong><p>{t('creatorTutorials.trustedPublishingDescription')}</p></div></div>
      {error && <div className="workspace-feedback error" role="alert">{error}</div>}
      {notice && <div className="workspace-feedback success" role="status">{notice}</div>}
      <section className="workspace-panel tutorial-create-panel">
        <span className="workspace-kicker">{t('creatorTutorials.startResource')}</span><h2>{t('creatorTutorials.createTutorial')}</h2>
        <form className="tutorial-form" onSubmit={createTutorial}>
          <label htmlFor="tutorial-title">{t('creatorTutorials.tutorialTitle')}</label>
          <input id="tutorial-title" value={title} onChange={e => setTitle(e.target.value)} minLength={4} maxLength={220} required placeholder={t('creatorTutorials.titlePlaceholder')}/>
          <label htmlFor="tutorial-short">{t('creatorTutorials.shortDescription')}</label>
          <input id="tutorial-short" value={shortDescription} onChange={e => setShortDescription(e.target.value)} maxLength={500} placeholder={t('creatorTutorials.shortDescriptionPlaceholder')}/>
          <label htmlFor="tutorial-description">{t('creatorTutorials.fullDescription')}</label>
          <textarea id="tutorial-description" value={description} onChange={e => setDescription(e.target.value)} maxLength={20000} rows={4} placeholder={t('creatorTutorials.fullDescriptionPlaceholder')}/>
          <label htmlFor="tutorial-language">{t('creator.contentLanguage')}</label>
          <select id="tutorial-language" value={languageCode} onChange={event => setLanguageCode(event.target.value)} required>
            {languageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}
            {!languageOptions.length && <option value="en">{t('creator.noLanguageOptions')}</option>}
          </select>
          <p className="field-hint">{t('creator.contentLanguageHint')}</p>
          <label htmlFor="tutorial-category">{t('creatorTutorials.categoryOptional')}</label>
          <select id="tutorial-category" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
            <option value="">{t('creatorTutorials.chooseCategoryLater')}</option>
            {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <button className="button button-primary" type="submit" disabled={busy}><Plus size={17}/>{busy ? t('creatorTutorials.creating') : t('creatorTutorials.createDraft')}</button>
        </form>
      </section>
      <section className="workspace-panel tutorial-list-panel">
        <span className="workspace-kicker">{t('creatorTutorials.yourContent')}</span><h2>{t('creatorTutorials.savedTutorials')}</h2>
        {products.length ? <div className="tutorial-list">
          {products.map(product => <button type="button" key={product.id} className={selectedId === product.id ? 'tutorial-list-item selected' : 'tutorial-list-item'} onClick={() => setSelectedId(product.id)}>
            <span><strong>{product.title}</strong><small>{product.language_code?.toUpperCase() || 'EN'} · {product.lesson_count || 0} lessons · v{product.major_version || 1}.{product.minor_version || 0}.{product.patch_version || 0}</small></span>
            <span className="tutorial-state">{String(product.version_status || 'draft').replaceAll('_', ' ')} · {String(product.moderation_status || 'pending').replaceAll('_', ' ')}</span>
          </button>)}
        </div> : <p className="workspace-empty">{t('creatorTutorials.noTutorials')}</p>}
      </section>
      {selectedId && <section className="workspace-panel">
        <span className="workspace-kicker">{t('creatorTutorials.productPresentation')}</span><h2>{t('creatorTutorials.coverImage')}</h2>
        {selectedProduct?.cover_image_url && <img src={selectedProduct.cover_image_url} alt={`Cover for ${selectedProduct.title}`} style={{ display: 'block', width: '100%', maxWidth: 520, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 12, marginBottom: 14 }}/>}
        <label htmlFor="creator-tutorial-cover">{t('creatorTutorials.coverUploadHint')}</label>
        <input id="creator-tutorial-cover" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} disabled={coverBusy || !canEditSelected}/>
        <small>{t('creatorTutorials.coverDimensionsHint')}</small>
        {coverBusy && <p role="status">{t('creatorTutorials.coverUploading')}</p>}
      </section>}
      {selectedId && <section className="workspace-panel">
        <span className="workspace-kicker">{t('creatorTutorials.pricingReleases')}</span><h2>{t('creatorTutorials.versionPricing')}</h2>
        <div className="workspace-data-row"><span>{t('creatorTutorials.currentVersion')}<small>{selectedProduct?.version_label || `v${selectedProduct?.major_version || 1}.${selectedProduct?.minor_version || 0}.${selectedProduct?.patch_version || 0}`} · {selectedProduct?.version_status || 'draft'}</small></span><strong>{selectedProduct?.is_free ? t('creatorTutorials.freeVersion') : selectedProduct?.price_minor != null ? formatMinorAmount(selectedProduct.price_minor, selectedProduct.currency_code || 'USD') : t('creatorTutorials.priceNotSet')}</strong></div>
        {canEditSelected && <form className="tutorial-form" onSubmit={savePricing}>
          <h3>{t('creatorTutorials.draftPrice')}</h3>
          <label htmlFor="creator-price-currency">{t('creatorTutorials.currencyCode')}</label><input id="creator-price-currency" value={pricing.currencyCode} onChange={event => setPricing(current => ({ ...current, currencyCode: event.target.value.toUpperCase() }))} minLength={3} maxLength={3} required disabled={pricingBusy}/>
          <label htmlFor="creator-price-minor">{t('creatorTutorials.priceMinor')}</label><input id="creator-price-minor" type="number" min="0" step="1" value={pricing.priceMinor} onChange={event => setPricing(current => ({ ...current, priceMinor: event.target.value }))} required disabled={pricingBusy || pricing.isFree}/>
          <label><input type="checkbox" checked={pricing.isFree} onChange={event => setPricing(current => ({ ...current, isFree: event.target.checked, priceMinor: event.target.checked ? '0' : current.priceMinor === '0' ? '1' : current.priceMinor }))} disabled={pricingBusy}/> {t('creatorTutorials.freeVersion')}</label>
          <button className="button button-primary" type="submit" disabled={pricingBusy}>{pricingBusy ? t('creatorTutorials.saving') : t('creatorTutorials.savePricing')}</button>
          <small>{t('creatorTutorials.currencyNote')}</small>
        </form>}
        <div className="lesson-list"><h3>{t('creatorTutorials.versionHistory')}</h3>
          {versions.map(version => <div className="workspace-data-row" key={version.id}><span><strong>{version.version_label}</strong><small>{version.status} · {version.is_free ? 'Free' : formatMinorAmount(version.price_minor, version.currency_code)} · {version.lesson_count} lesson(s)</small></span>{version.status === 'draft' && <button className="button button-secondary" type="button" onClick={() => editVersion(version)}>{t('creatorTutorials.editDetails')}</button>}</div>)}
        </div>
        {(canEditSelected || selectedProduct?.version_status === 'published') && <form className="tutorial-form" onSubmit={saveVersion}>
          <h3>{versionForm.id ? 'Edit draft version' : 'Prepare a later version'}</h3>
          <label htmlFor="creator-version-semantic">{t('creatorTutorials.semanticVersion')}</label><input id="creator-version-semantic" value={versionForm.semantic} onChange={event => setVersionForm(current => ({ ...current, semantic: event.target.value }))} placeholder="2.0.0" required disabled={versionBusy}/>
          <label htmlFor="creator-version-notes">{t('creatorTutorials.releaseNotes')}</label><textarea id="creator-version-notes" rows="3" maxLength={10000} value={versionForm.releaseNotes} onChange={event => setVersionForm(current => ({ ...current, releaseNotes: event.target.value }))} disabled={versionBusy}/>
          <div className="tutorial-form-actions"><button className="button button-primary" type="submit" disabled={versionBusy}>{versionBusy ? t('creatorTutorials.saving') : versionForm.id ? t('creatorTutorials.saveVersionDetails') : t('creatorTutorials.createLaterVersion')}</button>{versionForm.id && <button className="button button-secondary" type="button" onClick={() => setVersionForm({ id: '', semantic: '', releaseNotes: '' })}>{t('creatorTutorials.cancel')}</button>}</div>
        </form>}
        {selectedProduct?.moderation_status === 'approved' && selectedProduct?.version_status === 'draft' && <button className="button button-primary" type="button" onClick={publishVersion} disabled={busy}>{t('creatorTutorials.publishVersion')}</button>}
        {selectedProduct?.publication_status === 'published' && <button className="button button-secondary" type="button" onClick={unpublishTutorial} disabled={busy}>{t('creatorTutorials.unpublishTutorial')}</button>}
        {selectedProduct?.moderation_status !== 'approved' && canEditSelected && <p className="workspace-empty">{t('creatorTutorials.trustedSubmissionHint')}</p>}
      </section>}
      {selectedId && <section className="workspace-panel" aria-labelledby="creator-translation-heading">
        <span className="workspace-kicker">{t('creatorTutorials.translationWorkspace')}</span>
        <h2 id="creator-translation-heading">{t('creatorTutorials.translationWorkspace')}</h2>
        <p className="workspace-footnote">{t('creatorTutorials.translationIntro')}</p>
        {translationError && <p className="workspace-feedback error" role="alert">{translationError}</p>}
        {translationNotice && <p className="workspace-feedback success" role="status">{translationNotice}</p>}
        {translationRows.map(row => <div className="workspace-data-row" key={row.id}>
          <span><strong>{row.native_name} · {row.language_name}</strong><small>{row.status === 'approved' ? t('creatorTutorials.translationApproved') : row.status === 'rejected' ? t('creatorTutorials.translationRejected') : t('creatorTutorials.translationPending')}</small></span>
          {row.moderation_notes && <small>{row.moderation_notes}</small>}
        </div>)}
        <form className="tutorial-form" onSubmit={submitTranslation}>
          <label htmlFor="creator-translation-locale">{t("creatorTutorials.translationLanguage")}</label>
          <select id="creator-translation-locale" value={translationLocale} onChange={event => selectTranslationLocale(event.target.value)} required>
            {languageOptions.filter(option => option.locale_code !== selectedProduct?.language_code).map(option => <option key={option.locale_code} value={option.locale_code}>{option.native_name} · {option.language_name}</option>)}
          </select>
          <label htmlFor="creator-translation-title">{t("creatorTutorials.translationTitle")}</label>
          <input id="creator-translation-title" value={translationForm.title} onChange={event => setTranslationForm(current => ({ ...current, title: event.target.value }))} minLength={4} maxLength={220} required/>
          <label htmlFor="creator-translation-short">{t("creatorTutorials.translationShortDescription")}</label>
          <input id="creator-translation-short" value={translationForm.shortDescription} onChange={event => setTranslationForm(current => ({ ...current, shortDescription: event.target.value }))} maxLength={500}/>
          <label htmlFor="creator-translation-description">{t("creatorTutorials.translationDescription")}</label>
          <textarea id="creator-translation-description" value={translationForm.description} onChange={event => setTranslationForm(current => ({ ...current, description: event.target.value }))} rows={5} minLength={40} maxLength={20000} required/>
          <button className="button button-primary" type="submit" disabled={translationBusy || !translationLocale}>{translationBusy ? t("creatorTutorials.translationSaving") : t("creatorTutorials.translationSubmit")}</button>
        </form>
      </section>}
      {selectedId && <section className="workspace-panel tutorial-editor-panel" id="lesson-editor">
        <span className="workspace-kicker">{t('creatorTutorials.lessonBuilder')}</span><h2>{editingLesson ? t('creatorTutorials.editLesson') : t('creatorTutorials.addLesson')}</h2>
        {selectedProduct?.moderation_status === 'rejected' && selectedProduct.moderation_notes && <div className="workspace-feedback error" role="note"><strong>{t('creatorTutorials.reviewerFeedback')}</strong> {selectedProduct.moderation_notes}</div>}
        {canEditSelected ? <form className="tutorial-form" onSubmit={saveLesson}>
          <label htmlFor="lesson-title">{t('creatorTutorials.lessonTitle')}</label><input id="lesson-title" value={lessonTitle} onChange={e => setLessonTitle(e.target.value)} minLength={2} maxLength={220} required placeholder={t('creatorTutorials.lessonTitlePlaceholder')}/>
          <label htmlFor="lesson-intro">{t('creatorTutorials.lessonIntroduction')}</label><textarea id="lesson-intro" value={lessonIntroduction} onChange={e => setLessonIntroduction(e.target.value)} rows={2} maxLength={5000} placeholder={t('creatorTutorials.lessonIntroPlaceholder')}/>
          <label htmlFor="lesson-content">{t('creatorTutorials.lessonContent')}</label><textarea id="lesson-content" value={lessonContent} onChange={e => setLessonContent(e.target.value)} rows={9} maxLength={50000} placeholder={t('creatorTutorials.lessonContentPlaceholder')}/>
          <div className="tutorial-form-actions"><button className="button button-primary" type="submit" disabled={busy}><Save size={16}/>{busy ? t('creatorTutorials.saving') : editingLesson ? t('creatorTutorials.saveChanges') : t('creatorTutorials.addLesson')}</button>{editingLesson && <button className="button button-secondary" type="button" onClick={() => { setEditingLesson(''); setLessonTitle(''); setLessonIntroduction(''); setLessonContent(''); }}>{t('creatorTutorials.cancelEdit')}</button>}</div>
        </form> : <div className="workspace-notice" role="status"><ShieldCheck size={18}/><div><strong>{selectedProduct?.version_status === 'submitted' ? t('creatorTutorials.underReview') : t('creatorTutorials.versionApproved')}</strong><p>{selectedProduct?.version_status === 'submitted' ? t('creatorTutorials.awaitingPricing') : t('creatorTutorials.versionPrivate')}</p></div></div>}
        <div className="lesson-list"><h3>{t('creatorTutorials.lessonsInTutorial')}</h3>
          {lessons.length ? lessons.map((lesson, index) => <article className="lesson-row" key={lesson.id}><span className="lesson-number">{index + 1}</span><div><strong>{lesson.title}</strong><p>{lesson.introduction || t('creatorTutorials.noIntroduction')}</p>
            <div className="lesson-media-manager"><strong>{t('creatorTutorials.learningFiles')}</strong>
              {(lessonMedia[lesson.id] || []).map(media => <div className="workspace-data-row" key={media.id}><span>{media.original_filename || media.media_type}<small>{media.media_type} · {Math.ceil(Number(media.size_bytes || 0) / 1024)} KB</small></span>{canEditSelected && <button className="button button-secondary" type="button" disabled={Boolean(mediaBusy)} onClick={() => removeLessonFile(lesson, media)}>{t('creatorTutorials.remove')}</button>}</div>)}
              {canEditSelected && <label className="lesson-media-upload">{t('creatorTutorials.addLearningFile')}<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf" disabled={Boolean(mediaBusy)} onChange={event => { const file = event.target.files?.[0]; if (file) uploadLessonFile(lesson, file); event.target.value = ''; }}/></label>}
              {mediaBusy === lesson.id && <small role="status">{t('creatorTutorials.uploadingLearningFile')}</small>}
            </div>
          </div>{canEditSelected && lesson.version_status === 'draft' && <button className="button button-secondary" type="button" onClick={() => editLesson(lesson)}>{t('creatorTutorials.edit')}</button>}</article>) : <p className="workspace-empty">{t('creatorTutorials.noLessons')}</p>}
          {canEditSelected && selectedProduct?.moderation_status !== 'approved' && <button className="button button-primary" type="button" onClick={submitForReview} disabled={busy || lessons.length === 0}>{busy ? t('creatorTutorials.submitting') : t('creatorTutorials.confirmSubmission')}</button>}
        </div>
      </section>}
    </main>
  </div>;
}
