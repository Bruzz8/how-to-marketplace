import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import LinkExtension from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import FontFamily from '@tiptap/extension-font-family';
import { ArrowLeft, BookOpen, Check, CloudUpload, FilePlus2, FolderOpen, ImagePlus, Italic, Link2, List, ListOrdered, LoaderCircle, Plus, Redo2, Save, Search, ShieldCheck, Sparkles, Strikethrough, Table2, Type, Underline as UnderlineIcon, Undo2, Video, Bold, Heading1, Heading2, Quote, Minus, Eye, AlignLeft, AlignCenter, AlignRight, AlignJustify, Highlighter } from 'lucide-react';
import { apiRequest } from '../lib/api';
import './studio.css';

const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] };
const FontSize = Extension.create({
  name: 'fontSize',
  addGlobalAttributes() {
    return [{ types: ['textStyle'], attributes: { fontSize: {
      default: null,
      parseHTML: element => element.style.fontSize || null,
      renderHTML: attributes => attributes.fontSize ? { style: 'font-size: ' + attributes.fontSize } : {},
    } } }];
  },
});
const EDITOR_EXTENSIONS = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Underline, TextStyle, Color, Highlight.configure({ multicolor: true }), TextAlign.configure({ types: ['heading', 'paragraph'] }), FontFamily, FontSize,
  LinkExtension.configure({ openOnClick: false, protocols: ['http', 'https', 'mailto'] }),
  Image.configure({ inline: false, allowBase64: false }),
  Table.configure({ resizable: true }), TableRow, TableHeader, TableCell,
];

function countWords(node) {
  if (!node) return 0;
  const own = typeof node.text === 'string' ? node.text.trim().split(/\s+/).filter(Boolean).length : 0;
  return own + (Array.isArray(node.content) ? node.content.reduce((sum, child) => sum + countWords(child), 0) : 0);
}

function Tool({ label, active, disabled, onClick, children }) {
  return <button type="button" className={active ? 'studio-tool active' : 'studio-tool'} title={label} aria-label={label} disabled={disabled} onClick={onClick}>{children}</button>;
}

export default function StudioPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [identity, setIdentity] = useState(null);
  const [products, setProducts] = useState([]);
  const [selectedId, setSelectedId] = useState(params.get('product') || '');
  const [project, setProject] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [lessonId, setLessonId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [introduction, setIntroduction] = useState('');
  const [document, setDocument] = useState(EMPTY_DOC);
  const [newTitle, setNewTitle] = useState('');
  const [projectFormat, setProjectFormat] = useState('mixed');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState('saved');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [library, setLibrary] = useState(!selectedId);
  const [coverBusy, setCoverBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedAssetName, setUploadedAssetName] = useState('');
  const mediaInputRef = useRef(null);
  const uploadAbortRef = useRef(null);
  const [watermark, setWatermark] = useState({ enabled: true, opacity: 18, position: 'diagonal' });
  const [watermarkBusy, setWatermarkBusy] = useState(false);
  const timer = useRef(null);
  const ready = useRef(false);

  const roles = identity?.roles || [];
  const companyAdmin = roles.some(r => ['super_admin','platform_admin'].includes(r)) && (identity?.permissions || []).includes('company_products.manage');
  const creator = roles.includes('creator');
  const mode = companyAdmin ? 'company' : 'creator';

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const auth = await apiRequest('/api/auth/me');
        const user = auth.user || {};
        if (!active) return;
        setIdentity(user);
        const admin = user.roles?.some(r => ['super_admin','platform_admin'].includes(r)) && user.permissions?.includes('company_products.manage');
        if (!admin && !user.roles?.includes('creator')) throw new Error('Your account does not have Studio permissions.');
        const result = await apiRequest(admin ? '/api/admin/company-products' : '/api/creators/tutorials');
        if (!active) return;
        const list = result.products || [];
        setProducts(list);
        const id = params.get('product') || list[0]?.id || '';
        setSelectedId(id);
        setLibrary(!id);
      } catch (err) { if (active) setError(err.message || 'Studio access could not be checked.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [params]);

  const openProject = useCallback(async id => {
    if (!id) return;
    setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + id);
      setProject(result.product);
      setProjectTitle(result.product.title || '');
      setProjectFormat(result.product.studioSettings?.format || 'mixed');
      setShortDescription(result.product.shortDescription || '');
      setDescription(result.product.description || '');
      setLessons(result.lessons || []);
      const first = result.lessons?.[0];
      setLessonId(first?.id || '');
      setLessonTitle(first?.title || '');
      setIntroduction(first?.introduction || '');
      setDocument(first?.content_document || EMPTY_DOC);
      ready.current = true;
      setSaveState('saved');
      setLibrary(false);
    } catch (err) { setError(err.message || 'This project could not be opened.'); }
  }, []);

  useEffect(() => { if (selectedId && identity) openProject(selectedId); }, [selectedId, identity, openProject]);

  const editor = useEditor({
    extensions: EDITOR_EXTENSIONS, content: EMPTY_DOC,
    editorProps: { attributes: { class: 'studio-editor-content', 'aria-label': 'Tutorial content editor' } },
    onUpdate: ({ editor: activeEditor }) => { setDocument(activeEditor.getJSON()); setSaveState('unsaved'); },
  });

  useEffect(() => {
    if (editor && lessonId) editor.commands.setContent(document || EMPTY_DOC, false);
  }, [editor, lessonId]);

  useEffect(() => {
    const saved = project?.studioSettings?.watermark;
    if (saved) setWatermark({ enabled: saved.enabled !== false, opacity: Number(saved.opacity ?? 18), position: saved.position || 'diagonal' });
  }, [project]);

  useEffect(() => {
    const guard = event => {
      if (saveState === 'unsaved' || saveState === 'saving' || saveState === 'error') {
        event.preventDefault(); event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [saveState]);

  const wordCount = useMemo(() => countWords(document), [document]);
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 200));

  const filtered = useMemo(() => products.filter(p => String(p.title || '').toLowerCase().includes(query.toLowerCase())), [products, query]);

  async function createProject(event) {
    event.preventDefault();
    const title = newTitle.trim();
    if (title.length < 4) return;
    setCreating(true); setError('');
    try {
      const result = await apiRequest(companyAdmin ? '/api/admin/company-products' : '/api/creators/tutorials', {
        method: 'POST',
        body: JSON.stringify(companyAdmin
          ? { title, shortDescription: '', description: '', currencyCode: 'KES', isFree: true, priceMinor: 0, languageCode: 'en' }
          : { title, shortDescription: '', description: '', languageCode: 'en' }),
      });
      setProducts(items => [{ ...result.product, version_id: result.version?.id, version_status: 'draft' }, ...items]);
      setNewTitle('');
      setSelectedId(result.product.id);
      setLibrary(false);
      navigate('/studio?product=' + result.product.id, { replace: true });
      setNotice('Private draft created. It has not been published.');
    } catch (err) { setError(err.message || 'Project creation failed.'); }
    finally { setCreating(false); }
  }

  async function addLesson() {
    if (!selectedId) return;
    setSaving(true); setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + selectedId + '/lessons', {
        method: 'POST', body: JSON.stringify({ title: 'Section ' + (lessons.length + 1), contentFormat: 'rich_text' }),
      });
      setLessons(items => [...items, result.lesson]);
      setLessonId(result.lesson.id);
      setLessonTitle(result.lesson.title);
      setIntroduction('');
      setDocument(result.lesson.content_document || EMPTY_DOC);
      editor?.commands.setContent(result.lesson.content_document || EMPTY_DOC, false);
      setSaveState('saved');
    } catch (err) { setError(err.message || 'Could not add a section.'); }
    finally { setSaving(false); }
  }

  const save = useCallback(async () => {
    if (!selectedId || !lessonId || !editor || !ready.current) return;
    setSaving(true); setSaveState('saving');
    try {
      const savedDoc = editor.getJSON();
      await apiRequest('/api/studio/products/' + selectedId + '/lessons/' + lessonId + '/document', {
        method: 'PUT',
        body: JSON.stringify({ title: lessonTitle, introduction, document: savedDoc, contentFormat: 'rich_text' }),
      });
      setSaveState('saved');
      setLessons(items => items.map(item => item.id === lessonId ? { ...item, title: lessonTitle, introduction, content_document: savedDoc } : item));
    } catch (err) { setSaveState('error'); setError(err.message || 'Save failed. Your changes remain in this editor; retry saving.'); }
    finally { setSaving(false); }
  }, [selectedId, lessonId, editor, lessonTitle, introduction]);

  useEffect(() => {
    if (!editor || !lessonId || !ready.current || saveState !== 'unsaved') return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 1500);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [document, lessonTitle, introduction, editor, lessonId, save, saveState]);

  async function moveSection(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= lessons.length) return;
    const next = [...lessons];
    [next[index], next[target]] = [next[target], next[index]];
    setLessons(next);
    try {
      await apiRequest('/api/studio/products/' + selectedId + '/lessons/reorder', {
        method: 'PATCH', body: JSON.stringify({ lessonIds: next.map(item => item.id) }),
      });
    } catch (err) {
      setLessons(lessons);
      setError(err.message || 'Section order could not be saved.');
    }
  }

  async function switchLesson(item) {
    if (timer.current) clearTimeout(timer.current);
    if (saveState === 'unsaved' || saveState === 'saving') await save();
    setLessonId(item.id); setLessonTitle(item.title); setIntroduction(item.introduction || '');
    setDocument(item.content_document || EMPTY_DOC);
    editor?.commands.setContent(item.content_document || EMPTY_DOC, false);
    setSaveState('saved');
  }

  async function saveMetadata() {
    if (!selectedId) return;
    setMetadataBusy(true); setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + selectedId + '/metadata', {
        method: 'PATCH', body: JSON.stringify({ title: projectTitle, shortDescription, description, languageCode: 'en' }),
      });
      setProject(current => ({ ...current, ...result.product }));
      setProjectTitle(result.product.title);
      setProducts(items => items.map(item => item.id === selectedId ? { ...item, ...result.product } : item));
      setNotice('Product details saved.');
    } catch (err) { setError(err.message || 'Product details could not be saved.'); }
    finally { setMetadataBusy(false); }
  }

  async function saveWatermark() {
    if (!selectedId) return;
    setWatermarkBusy(true); setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + selectedId + '/settings', {
        method: 'PATCH', body: JSON.stringify({ settings: { watermark: { ...watermark, text: project?.publisherName || (companyAdmin ? 'YB TECH COMPANY' : '') } } }),
      });
      setProject(current => ({ ...current, studioSettings: result.settings }));
      setNotice('Watermark preferences saved. Rendering onto buyer files is a separate pending milestone.');
    } catch (err) { setError(err.message || 'Watermark preferences could not be saved.'); }
    finally { setWatermarkBusy(false); }
  }

  async function uploadCover(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !selectedId) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP image smaller than 5 MB.'); return;
    }
    setCoverBusy(true); setError('');
    try {
      const prefix = companyAdmin ? '/api/admin/company-products/' : '/api/creators/tutorials/';
      const result = await apiRequest(prefix + selectedId + '/cover-image', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      setProject(p => ({ ...p, coverImageUrl: result.coverImage.url }));
      setProducts(items => items.map(p => p.id === selectedId ? { ...p, cover_image_url: result.coverImage.url } : p));
      setNotice('Cover image uploaded and optimized.');
    } catch (err) { setError(err.message || 'Cover upload failed.'); }
    finally { setCoverBusy(false); }
  }

  async function uploadStudioMedia(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedId || !lessonId) { if (file) setError('Create or select a lesson before uploading media.'); return; }
    const imageTypes = ['image/jpeg','image/png','image/webp'];
    const videoTypes = ['video/mp4','video/webm'];
    const isImage = imageTypes.includes(file.type);
    const isVideo = videoTypes.includes(file.type);
    const maxSize = isVideo ? 500 * 1024 * 1024 : 15 * 1024 * 1024;
    if ((!isImage && !isVideo) || file.size > maxSize) { setError('Images: JPEG, PNG or WebP up to 15 MB. Videos: MP4 or WebM up to 500 MB.'); return; }
    setUploadBusy(true); setUploadProgress(0); setUploadedAssetName(''); setError('');
    const controller = new AbortController(); uploadAbortRef.current = controller;
    let activeUploadId = null;
    try {
      const auth = await apiRequest('/api/studio/products/' + selectedId + '/assets/authorize', { method: 'POST', body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size, lessonId }) });
      activeUploadId = auth.uploadId;
      const chunkSize = auth.chunkSize || 6 * 1024 * 1024;
      let finalResult = null;
      for (let start = 0; start < file.size; start += chunkSize) {
        if (controller.signal.aborted) throw new Error('Upload cancelled.');
        const end = Math.min(start + chunkSize, file.size) - 1;
        const form = new FormData();
        form.append('file', file.slice(start, end + 1), file.name);
        form.append('api_key', auth.apiKey);
        form.append('timestamp', String(auth.timestamp));
        form.append('public_id', auth.publicId);
        form.append('overwrite', 'false');
        form.append('type', 'authenticated');
        form.append('signature', auth.signature);
        const headers = { 'X-Unique-Upload-Id': auth.uniqueUploadId, 'Content-Range': 'bytes ' + start + '-' + end + '/' + file.size };
        let response, result, lastError;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            response = await fetch(auth.uploadUrl, { method: 'POST', headers, body: form, signal: controller.signal });
            result = await response.json().catch(() => ({}));
            if (response.ok) break;
            lastError = new Error(result.error?.message || 'Cloudinary rejected an upload chunk (' + response.status + ').');
            if ((response.status === 401 || response.status === 403) && attempt < 2) {
              const refreshed = await apiRequest('/api/studio/products/' + selectedId + '/assets/' + auth.uploadId + '/refresh', { method: 'POST' });
              auth.timestamp = refreshed.timestamp; auth.signature = refreshed.signature;
              form.set('timestamp', String(auth.timestamp)); form.set('signature', auth.signature);
              continue;
            }
            if (response.status < 500 && response.status !== 429) throw lastError;
          } catch (err) {
            if (controller.signal.aborted) throw new Error('Upload cancelled.');
            lastError = err;
            if (attempt === 2) throw lastError;
          }
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
        }
        if (!response?.ok) throw lastError || new Error('A media chunk could not be uploaded.');
        if (result.done === true) finalResult = result;
        setUploadProgress(Math.round(((end + 1) / file.size) * 100));
      }
      if (!finalResult) throw new Error('Cloudinary did not confirm that the complete file was received.');
      await apiRequest('/api/studio/products/' + selectedId + '/assets/complete', { method: 'POST', body: JSON.stringify({ uploadId: auth.uploadId, cloudinaryResult: finalResult }) });
      setUploadedAssetName(file.name);
      setNotice('Uploaded ' + file.name + ' securely and attached it to this lesson. Buyer playback/display will activate when protected reader delivery is completed.');
    } catch (err) {
      if (activeUploadId) await apiRequest('/api/studio/products/' + selectedId + '/assets/' + activeUploadId + '/cancel', { method: 'POST' }).catch(() => {});
      setError(err.message || 'The media upload failed.');
    }
    finally { setUploadBusy(false); uploadAbortRef.current = null; }
  }
  function insertPlaceholder(label) {
    editor?.chain().focus().insertContent([{ type: 'paragraph', content: [{ type: 'text', text: '[' + label + ' — add your media here]' }] }, { type: 'paragraph' }]).run();
  }

  if (loading) return <div className="studio-loading"><LoaderCircle className="spin"/> Preparing your Studio…</div>;
  if (!creator && !companyAdmin) return <main className="studio-access-error"><ShieldCheck size={34}/><h1>Studio access required</h1><p>{error || 'Your account does not have the required permissions.'}</p><Link to="/">Return home</Link></main>;

  if (library || !selectedId) return <div className="studio-app">
    <header className="studio-header"><Link to={companyAdmin ? '/admin' : '/creator/dashboard'} className="studio-back"><ArrowLeft size={17}/> Dashboard</Link><Link className="studio-wordmark" to="/">HOW TO<span>?</span> <small>STUDIO</small></Link><span className="studio-role">{companyAdmin ? 'YB TECH COMPANY' : 'CREATOR WORKSPACE'}</span></header>
    <main className="studio-library">
      <div className="studio-library-intro"><div><span className="studio-eyebrow">YOUR CREATIVE WORKSPACE</span><h1>What are we creating today?</h1><p>Start from a blank project or continue building something you've already started.</p></div><div className="studio-intro-icon"><Sparkles size={34}/></div></div>
      <section className="studio-start-grid">
        <form className="studio-new-card" onSubmit={createProject}><div className="studio-card-icon"><FilePlus2 size={23}/></div><h2>Start a new project</h2><p>Create an e-book, tutorial or mixed-media learning product.</p><label htmlFor="studio-new-title">Project title</label><input id="studio-new-title" value={newTitle} onChange={e=>setNewTitle(e.target.value)} minLength={4} maxLength={220} required placeholder="e.g. The complete photography guide"/><label htmlFor="studio-project-format">What are you creating?</label><select id="studio-project-format" value={projectFormat} onChange={e=>setProjectFormat(e.target.value)}><option value="mixed">Mixed-media tutorial</option><option value="ebook">E-book / document</option><option value="step_by_step">Step-by-step tutorial</option><option value="video_course">Video course</option><option value="image_guide">Photo / screenshot guide</option></select><button className="studio-primary" disabled={creating || newTitle.trim().length<4}>{creating?'Creating draft…':<><Plus size={17}/> Create project</>}</button></form>
        <div className="studio-import-card"><div className="studio-card-icon"><CloudUpload size={23}/></div><h2>Bring in existing work</h2><p>Import a document or existing tutorial and continue editing in Studio.</p><div className="studio-import-types"><span>PDF</span><span>Word</span><span>Images</span><span>Video</span></div><small>PDF/Word conversion and bulk media import are scheduled for the import milestone. Existing work is not discarded.</small></div>
      </section>
      {error && <div className="studio-feedback error" role="alert">{error}</div>}
      <section className="studio-project-section"><div className="studio-section-heading"><div><span className="studio-eyebrow">PROJECT LIBRARY</span><h2>Your projects</h2></div><label className="studio-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects"/></label></div>
        {filtered.length ? <div className="studio-project-grid">{filtered.map(item=><button type="button" className="studio-project-card" key={item.id} onClick={()=>{setSelectedId(item.id);navigate('/studio?product='+item.id);}}><div className="studio-project-cover">{item.cover_image_url?<img src={item.cover_image_url} alt=""/>:<BookOpen size={28}/>}</div><div className="studio-project-info"><strong>{item.title}</strong><span>{item.lesson_count||0} sections · {String(item.version_status||'draft').replaceAll('_',' ')}</span><small>Open in Studio <ArrowLeft size={13}/></small></div></button>)}</div>:<div className="studio-empty"><FolderOpen size={32}/><h3>Your library is ready</h3><p>Create your first project to begin.</p></div>}
      </section>
    </main>
  </div>;

  return <div className="studio-app studio-editor-app">
    <header className="studio-header"><button className="studio-back" type="button" onClick={async()=>{if (saveState === 'unsaved' || saveState === 'saving') await save();setLibrary(true);setProject(null);setSelectedId('');navigate('/studio');}}><ArrowLeft size={17}/> All projects</button><Link className="studio-wordmark" to="/">HOW TO<span>?</span> <small>STUDIO</small></Link><div className="studio-save-status">{saveState==='saving'?<><LoaderCircle className="spin" size={14}/> Saving…</>:saveState==='error'?'Save failed':<><Check size={15}/> All changes saved</>}</div></header>
    <div className="studio-editor-heading"><div><span className="studio-eyebrow">{companyAdmin?'COMPANY PROJECT':'CREATOR PROJECT'} · PRIVATE DRAFT</span><input className="studio-project-title" aria-label="Product title" value={projectTitle} onChange={e=>setProjectTitle(e.target.value)} maxLength={220}/><p>Build your content one section at a time. Changes save automatically.</p></div><div className="studio-editor-actions"><label className="studio-secondary"><ImagePlus size={16}/> {coverBusy?'Uploading…':'Add cover'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} disabled={coverBusy}/></label><button className="studio-secondary" type="button" onClick={()=>setNotice('Buyer preview is scheduled for the reader milestone.')}><Eye size={16}/> Preview</button></div></div>
    {error && <div className="studio-feedback error" role="alert">{error}</div>}{notice && <div className="studio-feedback success" role="status">{notice}</div>}
    <div className="studio-workspace">
      <aside className="studio-outline"><div className="studio-outline-head"><span>CONTENT OUTLINE</span><button type="button" onClick={addLesson} title="Add section"><Plus size={17}/></button></div><div className="studio-outline-list">{lessons.map((item,index)=><div className={lessonId===item.id?'studio-outline-row selected':'studio-outline-row'} key={item.id}><button type="button" className="studio-outline-select" onClick={()=>switchLesson(item)}><span>{String(index+1).padStart(2,'0')}</span><strong>{item.title}</strong></button><div className="studio-outline-move"><button type="button" aria-label="Move section up" disabled={index===0} onClick={()=>moveSection(index,-1)}>↑</button><button type="button" aria-label="Move section down" disabled={index===lessons.length-1} onClick={()=>moveSection(index,1)}>↓</button></div></div>)}</div><button type="button" className="studio-add-section" onClick={addLesson} disabled={saving}><Plus size={16}/> Add section</button><div className="studio-outline-tip"><ShieldCheck size={16}/><p>Your draft is private. Creator publishing remains disabled until creator payouts are ready.</p></div></aside>
      <main className="studio-canvas-area">
        {lessonId?<><div className="studio-document-meta"><input aria-label="Section title" value={lessonTitle} onChange={e=>{setLessonTitle(e.target.value);setSaveState('unsaved');}} placeholder="Section title"/><span>Autosave on</span></div><input className="studio-introduction" value={introduction} onChange={e=>{setIntroduction(e.target.value);setSaveState('unsaved');}} placeholder="Add a short introduction (optional)"/>
          <div className="studio-toolbar" role="toolbar" aria-label="Text formatting">
            <Tool label="Undo" disabled={!editor?.can().undo()} onClick={()=>editor?.chain().focus().undo().run()}><Undo2 size={17}/></Tool><Tool label="Redo" disabled={!editor?.can().redo()} onClick={()=>editor?.chain().focus().redo().run()}><Redo2 size={17}/></Tool><i/>
            <Tool label="Paragraph" onClick={()=>editor?.chain().focus().setParagraph().run()}><Type size={17}/></Tool><Tool label="Heading 1" active={editor?.isActive('heading',{level:1})} onClick={()=>editor?.chain().focus().toggleHeading({level:1}).run()}><Heading1 size={18}/></Tool><Tool label="Heading 2" active={editor?.isActive('heading',{level:2})} onClick={()=>editor?.chain().focus().toggleHeading({level:2}).run()}><Heading2 size={18}/></Tool><select className="studio-toolbar-select" aria-label="Font family" defaultValue="Arial" onChange={e=>editor?.chain().focus().setFontFamily(e.target.value).run()}><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="Verdana">Verdana</option><option value="Times New Roman">Times New Roman</option><option value="Trebuchet MS">Trebuchet</option></select><select className="studio-toolbar-select studio-size-select" aria-label="Font size" defaultValue="16px" onChange={e=>editor?.chain().focus().setMark('textStyle',{fontSize:e.target.value}).run()}><option value="12px">12</option><option value="14px">14</option><option value="16px">16</option><option value="18px">18</option><option value="22px">22</option><option value="28px">28</option><option value="36px">36</option></select><i/>
            <Tool label="Bold" active={editor?.isActive('bold')} onClick={()=>editor?.chain().focus().toggleBold().run()}><Bold size={17}/></Tool><Tool label="Italic" active={editor?.isActive('italic')} onClick={()=>editor?.chain().focus().toggleItalic().run()}><Italic size={17}/></Tool><Tool label="Underline" active={editor?.isActive('underline')} onClick={()=>editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon size={17}/></Tool><Tool label="Strikethrough" active={editor?.isActive('strike')} onClick={()=>editor?.chain().focus().toggleStrike().run()}><Strikethrough size={17}/></Tool><label className="studio-colour-tool" title="Text colour">A<input type="color" aria-label="Text colour" defaultValue="#24364b" onChange={e=>editor?.chain().focus().setColor(e.target.value).run()}/></label><Tool label="Highlight" active={editor?.isActive('highlight')} onClick={()=>editor?.chain().focus().toggleHighlight({color:'#fff0a6'}).run()}><Highlighter size={17}/></Tool><i/>
            <Tool label="Bullet list" active={editor?.isActive('bulletList')} onClick={()=>editor?.chain().focus().toggleBulletList().run()}><List size={17}/></Tool><Tool label="Numbered list" active={editor?.isActive('orderedList')} onClick={()=>editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></Tool><Tool label="Quote" active={editor?.isActive('blockquote')} onClick={()=>editor?.chain().focus().toggleBlockquote().run()}><Quote size={17}/></Tool><Tool label="Align left" onClick={()=>editor?.chain().focus().setTextAlign('left').run()}><AlignLeft size={17}/></Tool><Tool label="Align centre" onClick={()=>editor?.chain().focus().setTextAlign('center').run()}><AlignCenter size={17}/></Tool><Tool label="Align right" onClick={()=>editor?.chain().focus().setTextAlign('right').run()}><AlignRight size={17}/></Tool><Tool label="Justify" onClick={()=>editor?.chain().focus().setTextAlign('justify').run()}><AlignJustify size={17}/></Tool><Tool label="Insert link" onClick={()=>{const url=window.prompt('Enter a secure https:// link');if(url && /^https:\/\//i.test(url))editor?.chain().focus().setLink({href:url}).run();}}><Link2 size={17}/></Tool><Tool label="Insert table" onClick={()=>editor?.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run()}><Table2 size={17}/></Tool><Tool label="Divider" onClick={()=>editor?.chain().focus().setHorizontalRule().run()}><Minus size={17}/></Tool>
          </div>
          <div className="studio-insert-row"><span>ADD CONTENT</span><input ref={mediaInputRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={uploadStudioMedia} hidden/><button type="button" disabled={uploadBusy || !lessonId} onClick={()=>mediaInputRef.current?.click()}><CloudUpload size={15}/> Upload image/video</button><button type="button" onClick={()=>insertPlaceholder('Table placeholder')}><Table2 size={15}/> Table</button><small className="studio-upload-hint">Images up to 15 MB · videos up to 500 MB</small></div>{uploadBusy&&<div className="studio-upload-progress" role="status"><div><span>Uploading in secure chunks… {uploadProgress}%</span><button type="button" onClick={()=>uploadAbortRef.current?.abort()}>Cancel</button></div><progress max="100" value={uploadProgress}/></div>}{uploadedAssetName&&<p className="studio-upload-success"><Check size={14}/> Attached privately: {uploadedAssetName}</p>}
          <div className="studio-paper"><EditorContent editor={editor}/></div><div className="studio-bottom-save"><span>{saveState==='saved'?'Saved to your private draft':saveState==='saving'?'Saving your work…':saveState==='error'?'Could not save — retry below':'Unsaved changes'} · {wordCount} words · ~{readingMinutes} min read</span><button type="button" className="studio-primary" onClick={save} disabled={saving}><Save size={16}/> Save now</button></div>
        </>:<div className="studio-empty"><BookOpen size={32}/><h3>Start with your first section</h3><p>Add a chapter or lesson to begin writing.</p><button type="button" className="studio-primary" onClick={addLesson}><Plus size={17}/> Add first section</button></div>}
      </main>
      <aside className="studio-inspector"><div className="studio-inspector-title">DESIGN & DETAILS</div><section><h3>Product details</h3><label className="studio-detail-field">Short description<input maxLength={500} value={shortDescription} onChange={e=>setShortDescription(e.target.value)} placeholder="A concise catalogue summary"/></label><label className="studio-detail-field">Full description<textarea maxLength={20000} rows={5} value={description} onChange={e=>setDescription(e.target.value)} placeholder="What will the learner gain from this product?"/></label><button type="button" className="studio-secondary" onClick={saveMetadata} disabled={metadataBusy}>{metadataBusy?'Saving…':'Save product details'}</button></section><section><h3>Publisher identity</h3><p>{project?.publisherName || (companyAdmin ? 'YB TECH COMPANY' : 'Approved creator work name')}</p><small>Publisher attribution will be applied to buyer-facing outputs.</small></section><section><h3>Cover image</h3>{project?.coverImageUrl?<img className="studio-inspector-cover" src={project.coverImageUrl} alt="Product cover"/>:<p>No cover uploaded yet.</p>}<label className="studio-secondary"><ImagePlus size={15}/> Upload cover<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} disabled={coverBusy}/></label></section><section><h3>Publisher watermark</h3><p>Preview and save how your publisher name should appear. Final server-side rendering is still being built.</p><label className="studio-watermark-toggle"><input type="checkbox" checked={watermark.enabled} onChange={e=>setWatermark(w=>({...w,enabled:e.target.checked}))}/> Apply publisher watermark</label><label className="studio-watermark-control">Opacity <strong>{watermark.opacity}%</strong><input type="range" min="5" max="50" step="1" value={watermark.opacity} onChange={e=>setWatermark(w=>({...w,opacity:Number(e.target.value)}))}/></label><label className="studio-watermark-control">Placement<select value={watermark.position} onChange={e=>setWatermark(w=>({...w,position:e.target.value}))}><option value="diagonal">Diagonal repeat</option><option value="bottom">Bottom centre</option><option value="top">Top centre</option><option value="corner">Bottom corner</option></select></label><button type="button" className="studio-secondary" onClick={saveWatermark} disabled={watermarkBusy}>{watermarkBusy?'Saving…':'Save watermark preferences'}</button><span className="studio-coming">RENDERING NOT YET CONNECTED</span></section><section><h3>Import existing work</h3><p>PDF and Word conversion will preserve the original and create editable content.</p><span className="studio-coming">IN DEVELOPMENT</span></section></aside>
    </div>
  </div>;
}
