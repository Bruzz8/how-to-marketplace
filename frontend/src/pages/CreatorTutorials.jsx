import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Plus, Save, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMinorAmount } from '../lib/money';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

export default function CreatorTutorials() {
  const { t } = useLanguage();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [languageOptions, setLanguageOptions] = useState([]);
  const [languageCode, setLanguageCode] = useState('en');
  const [languageOptions, setLanguageOptions] = useState([]);
  const [languageCode, setLanguageCode] = useState('en');
  const [selectedId, setSelectedId] = useState('');
  const [lessons, setLessons] = useState([]);
  const [versions, setVersions] = useState([]);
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
      apiRequest('/api/catalogue/languages'),
    ]).then(([tutorialResult, categoryResult, languageResult]) => {
      if (!active) return;
      setProducts(tutorialResult.products || []);
      setCategories(categoryResult.categories || []);
      setLanguageOptions(languageResult.languages || []);
      setLanguageOptions(languageResult.languages || []);
      if (tutorialResult.products?.length) setSelectedId(tutorialResult.products[0].id);
      setLoading(false);
    }).catch(err => {
      if (active) { setError(err.message || 'We could not load your tutorial workspace.'); setLoading(false); }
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
    }).catch(err => { if (active) setError(err.message || 'Lessons and versions could not be loaded.'); });
    return () => { active = false; };
  }, [selectedId]);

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
      setNotice('Tutorial draft created. Add your first lesson below.');
    } catch (err) { setError(err.message || 'Tutorial could not be created.'); }
    finally { setBusy(false); }
  }


  async function uploadCover(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP image smaller than 5 MB.');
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
      setNotice('Tutorial cover image uploaded and optimized.');
    } catch (err) {
      setError(err.message || 'The cover image could not be uploaded.');
    } finally {
      setCoverBusy(false);
    }
  }

  async function uploadLessonFile(lesson, file) {
    if (!file || !selectedId) return;
    const limits = { 'image/jpeg': 10, 'image/png': 10, 'image/webp': 10, 'video/mp4': 100, 'video/webm': 100, 'application/pdf': 20 };
    if (!limits[file.type] || file.size > limits[file.type] * 1024 * 1024) {
      setError('Use JPEG, PNG, WebP (10 MB), MP4/WebM (100 MB) or PDF (20 MB).');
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
      setNotice('Learning file uploaded and stored privately.');
    } catch (err) { setError(err.message || 'The learning file could not be uploaded.'); }
    finally { setMediaBusy(''); }
  }

  async function removeLessonFile(lesson, media) {
    if (!window.confirm('Remove this learning file from your draft lesson?')) return;
    setMediaBusy(media.id); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/lessons/${lesson.id}/media/${media.id}`, { method: 'DELETE' });
      setLessonMedia(current => ({ ...current, [lesson.id]: (current[lesson.id] || []).filter(item => item.id !== media.id) }));
      setNotice('Learning file removed.');
    } catch (err) { setError(err.message || 'The learning file could not be removed.'); }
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
      setNotice('Draft version pricing saved.');
    } catch (err) { setError(err.message || 'Pricing could not be saved.'); }
    finally { setPricingBusy(false); }
  }

  function editVersion(version) {
    setVersionForm({ id: version.id, semantic: `${version.major_version}.${version.minor_version}.${version.patch_version}`, releaseNotes: version.release_notes || '' });
  }

  async function saveVersion(event) {
    event.preventDefault();
    const parts = versionForm.semantic.trim().split('.');
    if (parts.length !== 3 || parts.some(part => !/^\\d+$/.test(part))) {
      setError('Enter the version as major.minor.patch, for example 2.0.0.');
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
        setNotice('Draft version details saved.');
      } else {
        await apiRequest(`/api/creators/tutorials/${selectedId}/versions`, { method: 'POST', body: JSON.stringify(payload) });
        window.location.reload();
      }
    } catch (err) { setError(err.message || 'The product version could not be saved.'); }
    finally { setVersionBusy(false); }
  }

  async function publishVersion() {
    if (!window.confirm('Publish this version to the public catalogue?')) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/versions/${selectedProduct.version_id}/publish`, { method: 'POST' });
      window.location.reload();
    } catch (err) { setError(err.message || 'The version could not be published.'); }
    finally { setBusy(false); }
  }

  async function unpublishTutorial() {
    if (!window.confirm('Unpublish this tutorial from the public catalogue? Existing customer access will be preserved.')) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/api/creators/tutorials/${selectedId}/unpublish`, { method: 'POST' });
      window.location.reload();
    } catch (err) { setError(err.message || 'The tutorial could not be unpublished.'); }
    finally { setBusy(false); }
  }

  async function submitForReview() {
    if (!selectedId || !lessons.length) {
      setError('Add at least one lesson before submitting this tutorial.');
      return;
    }
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await apiRequest(`/api/creators/tutorials/${selectedId}/submit`, { method: 'POST' });
      setProducts(current => current.map(product => product.id === selectedId
        ? { ...product, moderation_status: result.product.moderationStatus, version_status: result.product.versionStatus }
        : product
      ));
      setNotice('Your tutorial has been accepted under the trusted creator policy. It does not need another manual content review.');
    } catch (err) {
      setError(err.message || 'The tutorial could not be submitted.');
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
      setNotice(editingLesson ? 'Lesson changes saved.' : 'Lesson added to your tutorial.');
    } catch (err) { setError(err.message || 'Lesson could not be saved.'); }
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

  if (loading) return <main id="main-content" tabIndex="-1" className="workspace-loading">Loading your tutorial studio…</main>;

  return <div className="workspace-shell">
    <aside className="workspace-sidebar">
      <Link className="workspace-brand" to="/">HOW TO<span>?</span></Link>
      <span className="workspace-kicker">CREATOR STUDIO</span>
      <nav aria-label="Workspace navigation"><Link to="/creator/dashboard"><ArrowLeft size={17}/> Overview</Link><a className="active" href="#tutorials"><BookOpen size={17}/> My tutorials</a></nav>
    </aside>
    <main id="main-content" tabIndex="-1" className="workspace-main creator-tutorials-main">
      <header className="workspace-topbar">
        <div><span className="workspace-kicker">CONTENT WORKSPACE</span><h1>Your tutorials</h1><p>Create structured learning resources and build them lesson by lesson.</p></div><LanguageSwitcher/>
        <Link className="button button-secondary" to="/creator/dashboard">Back to overview</Link>
      </header>
      <div className="workspace-notice"><ShieldCheck size={18}/><div><strong>Trusted creator publishing.</strong><p>Your creator account has already been approved. New tutorial submissions are automatically approved under the trusted creator policy; drafts remain private until the publishing workflow is completed.</p></div></div>
      {error && <div className="workspace-feedback error" role="alert">{error}</div>}
      {notice && <div className="workspace-feedback success" role="status">{notice}</div>}
      <section className="workspace-panel tutorial-create-panel">
        <span className="workspace-kicker">START A NEW RESOURCE</span><h2>Create a tutorial</h2>
        <form className="tutorial-form" onSubmit={createTutorial}>
          <label htmlFor="tutorial-title">Tutorial title</label>
          <input id="tutorial-title" value={title} onChange={e => setTitle(e.target.value)} minLength={4} maxLength={220} required placeholder="e.g. Build your first website"/>
          <label htmlFor="tutorial-short">Short description</label>
          <input id="tutorial-short" value={shortDescription} onChange={e => setShortDescription(e.target.value)} maxLength={500} placeholder="A clear one-sentence summary"/>
          <label htmlFor="tutorial-description">Full description</label>
          <textarea id="tutorial-description" value={description} onChange={e => setDescription(e.target.value)} maxLength={20000} rows={4} placeholder="What will learners understand or be able to do?"/>
          <label htmlFor="tutorial-language">{t('creator.contentLanguage')}</label>
          <select id="tutorial-language" value={languageCode} onChange={event => setLanguageCode(event.target.value)} required>
            {languageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}
            {!languageOptions.length && <option value="en">{t('creator.noLanguageOptions')}</option>}
          </select>
          <p className="field-hint">{t('creator.contentLanguageHint')}</p>
          <label htmlFor="tutorial-language">{t('creator.contentLanguage')}</label>
          <select id="tutorial-language" value={languageCode} onChange={event => setLanguageCode(event.target.value)} required>
            {languageOptions.map(language => <option key={language.locale_code} value={language.locale_code}>{language.native_name} · {language.language_name}</option>)}
          </select>
          <p className="field-hint">{t('creator.contentLanguageHint')}</p>
          <label htmlFor="tutorial-category">Category (optional)</label>
          <select id="tutorial-category" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
            <option value="">Choose a category later</option>
            {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <button className="button button-primary" type="submit" disabled={busy}><Plus size={17}/>{busy ? 'Creating…' : 'Create draft tutorial'}</button>
        </form>
      </section>
      <section className="workspace-panel tutorial-list-panel">
        <span className="workspace-kicker">YOUR CONTENT</span><h2>Saved tutorials</h2>
        {products.length ? <div className="tutorial-list">
          {products.map(product => <button type="button" key={product.id} className={selectedId === product.id ? 'tutorial-list-item selected' : 'tutorial-list-item'} onClick={() => setSelectedId(product.id)}>
            <span><strong>{product.title}</strong><small>{product.language_code?.toUpperCase() || 'EN'} · {product.lesson_count || 0} lessons · v{product.major_version || 1}.{product.minor_version || 0}.{product.patch_version || 0}</small></span>
            <span className="tutorial-state">{String(product.version_status || 'draft').replaceAll('_', ' ')} · {String(product.moderation_status || 'pending').replaceAll('_', ' ')}</span>
          </button>)}
        </div> : <p className="workspace-empty">You have not created a tutorial yet. Start with a draft above.</p>}
      </section>
      {selectedId && <section className="workspace-panel">
        <span className="workspace-kicker">PRODUCT PRESENTATION</span><h2>Tutorial cover image</h2>
        {selectedProduct?.cover_image_url && <img src={selectedProduct.cover_image_url} alt={`Cover for ${selectedProduct.title}`} style={{ display: 'block', width: '100%', maxWidth: 520, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 12, marginBottom: 14 }}/>}
        <label htmlFor="creator-tutorial-cover">Upload JPEG, PNG or WebP (maximum 5 MB)</label>
        <input id="creator-tutorial-cover" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} disabled={coverBusy || !canEditSelected}/>
        <small>Minimum dimensions 320 × 180 pixels. Images are automatically optimized for storefront delivery.</small>
        {coverBusy && <p role="status">Uploading and optimizing cover image…</p>}
      </section>}
      {selectedId && <section className="workspace-panel">
        <span className="workspace-kicker">PRICING & RELEASES</span><h2>Version pricing and publication</h2>
        <div className="workspace-data-row"><span>Current version<small>{selectedProduct?.version_label || `v${selectedProduct?.major_version || 1}.${selectedProduct?.minor_version || 0}.${selectedProduct?.patch_version || 0}`} · {selectedProduct?.version_status || 'draft'}</small></span><strong>{selectedProduct?.is_free ? 'Free' : selectedProduct?.price_minor != null ? formatMinorAmount(selectedProduct.price_minor, selectedProduct.currency_code || 'USD') : 'Price not set'}</strong></div>
        {canEditSelected && <form className="tutorial-form" onSubmit={savePricing}>
          <h3>Set current draft price</h3>
          <label htmlFor="creator-price-currency">Currency code</label><input id="creator-price-currency" value={pricing.currencyCode} onChange={event => setPricing(current => ({ ...current, currencyCode: event.target.value.toUpperCase() }))} minLength={3} maxLength={3} required disabled={pricingBusy}/>
          <label htmlFor="creator-price-minor">Price in minor units</label><input id="creator-price-minor" type="number" min="0" step="1" value={pricing.priceMinor} onChange={event => setPricing(current => ({ ...current, priceMinor: event.target.value }))} required disabled={pricingBusy || pricing.isFree}/>
          <label><input type="checkbox" checked={pricing.isFree} onChange={event => setPricing(current => ({ ...current, isFree: event.target.checked, priceMinor: event.target.checked ? '0' : current.priceMinor === '0' ? '1' : current.priceMinor }))} disabled={pricingBusy}/> This version is free</label>
          <button className="button button-primary" type="submit" disabled={pricingBusy}>{pricingBusy ? 'Saving…' : 'Save pricing'}</button>
          <small>Currency must be enabled for your merchant account before this version can be sold. Enter amounts in the currency's minor unit.</small>
        </form>}
        <div className="lesson-list"><h3>Version history</h3>
          {versions.map(version => <div className="workspace-data-row" key={version.id}><span><strong>{version.version_label}</strong><small>{version.status} · {version.is_free ? 'Free' : formatMinorAmount(version.price_minor, version.currency_code)} · {version.lesson_count} lesson(s)</small></span>{version.status === 'draft' && <button className="button button-secondary" type="button" onClick={() => editVersion(version)}>Edit details</button>}</div>)}
        </div>
        {(canEditSelected || selectedProduct?.version_status === 'published') && <form className="tutorial-form" onSubmit={saveVersion}>
          <h3>{versionForm.id ? 'Edit draft version' : 'Prepare a later version'}</h3>
          <label htmlFor="creator-version-semantic">Version (major.minor.patch)</label><input id="creator-version-semantic" value={versionForm.semantic} onChange={event => setVersionForm(current => ({ ...current, semantic: event.target.value }))} placeholder="2.0.0" required disabled={versionBusy}/>
          <label htmlFor="creator-version-notes">Release notes</label><textarea id="creator-version-notes" rows="3" maxLength={10000} value={versionForm.releaseNotes} onChange={event => setVersionForm(current => ({ ...current, releaseNotes: event.target.value }))} disabled={versionBusy}/>
          <div className="tutorial-form-actions"><button className="button button-primary" type="submit" disabled={versionBusy}>{versionBusy ? 'Saving…' : versionForm.id ? 'Save version details' : 'Create later version'}</button>{versionForm.id && <button className="button button-secondary" type="button" onClick={() => setVersionForm({ id: '', semantic: '', releaseNotes: '' })}>Cancel</button>}</div>
        </form>}
        {selectedProduct?.moderation_status === 'approved' && selectedProduct?.version_status === 'draft' && <button className="button button-primary" type="button" onClick={publishVersion} disabled={busy}>Publish this version</button>}
        {selectedProduct?.publication_status === 'published' && <button className="button button-secondary" type="button" onClick={unpublishTutorial} disabled={busy}>Unpublish tutorial</button>}
        {selectedProduct?.moderation_status !== 'approved' && canEditSelected && <p className="workspace-empty">Confirm the trusted creator submission after your content is ready; pricing and publication unlock after that confirmation.</p>}
      </section>}
      {selectedId && <section className="workspace-panel tutorial-editor-panel" id="lesson-editor">
        <span className="workspace-kicker">LESSON BUILDER</span><h2>{editingLesson ? 'Edit lesson' : 'Add a lesson'}</h2>
        {selectedProduct?.moderation_status === 'rejected' && selectedProduct.moderation_notes && <div className="workspace-feedback error" role="note"><strong>Reviewer feedback:</strong> {selectedProduct.moderation_notes}</div>}
        {canEditSelected ? <form className="tutorial-form" onSubmit={saveLesson}>
          <label htmlFor="lesson-title">Lesson title</label><input id="lesson-title" value={lessonTitle} onChange={e => setLessonTitle(e.target.value)} minLength={2} maxLength={220} required placeholder="e.g. Understanding the basics"/>
          <label htmlFor="lesson-intro">Introduction (optional)</label><textarea id="lesson-intro" value={lessonIntroduction} onChange={e => setLessonIntroduction(e.target.value)} rows={2} maxLength={5000} placeholder="Briefly introduce this lesson."/>
          <label htmlFor="lesson-content">Lesson content</label><textarea id="lesson-content" value={lessonContent} onChange={e => setLessonContent(e.target.value)} rows={9} maxLength={50000} placeholder="Write the lesson content here. Save the lesson, then attach images, videos or PDF learning files below."/>
          <div className="tutorial-form-actions"><button className="button button-primary" type="submit" disabled={busy}><Save size={16}/>{busy ? 'Saving…' : editingLesson ? 'Save changes' : 'Add lesson'}</button>{editingLesson && <button className="button button-secondary" type="button" onClick={() => { setEditingLesson(''); setLessonTitle(''); setLessonIntroduction(''); setLessonContent(''); }}>Cancel edit</button>}</div>
        </form> : <div className="workspace-notice" role="status"><ShieldCheck size={18}/><div><strong>{selectedProduct?.version_status === 'submitted' ? 'Under review' : 'This version is approved.'}</strong><p>{selectedProduct?.version_status === 'submitted' ? 'Your tutorial is approved and is awaiting the separate pricing and publishing controls.' : 'This version is approved for the next publishing step. Publishing and pricing controls are not available yet, so it remains private and cannot be purchased.'}</p></div></div>}
        <div className="lesson-list"><h3>Lessons in this tutorial</h3>
          {lessons.length ? lessons.map((lesson, index) => <article className="lesson-row" key={lesson.id}><span className="lesson-number">{index + 1}</span><div><strong>{lesson.title}</strong><p>{lesson.introduction || 'No introduction added.'}</p>
            <div className="lesson-media-manager"><strong>Learning files</strong>
              {(lessonMedia[lesson.id] || []).map(media => <div className="workspace-data-row" key={media.id}><span>{media.original_filename || media.media_type}<small>{media.media_type} · {Math.ceil(Number(media.size_bytes || 0) / 1024)} KB</small></span>{canEditSelected && <button className="button button-secondary" type="button" disabled={Boolean(mediaBusy)} onClick={() => removeLessonFile(lesson, media)}>Remove</button>}</div>)}
              {canEditSelected && <label className="lesson-media-upload">Add image, video or PDF<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf" disabled={Boolean(mediaBusy)} onChange={event => { const file = event.target.files?.[0]; if (file) uploadLessonFile(lesson, file); event.target.value = ''; }}/></label>}
              {mediaBusy === lesson.id && <small role="status">Uploading learning file…</small>}
            </div>
          </div>{canEditSelected && lesson.version_status === 'draft' && <button className="button button-secondary" type="button" onClick={() => editLesson(lesson)}>Edit</button>}</article>) : <p className="workspace-empty">No lessons yet. Add the first lesson using the editor above.</p>}
          {canEditSelected && selectedProduct?.moderation_status !== 'approved' && <button className="button button-primary" type="button" onClick={submitForReview} disabled={busy || lessons.length === 0}>{busy ? 'Submitting…' : 'Confirm trusted submission'}</button>}
        </div>
      </section>}
    </main>
  </div>;
}
