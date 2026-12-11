import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import { ArrowLeft, BookOpen, Check, CloudUpload, ImagePlus, LoaderCircle, Plus, Save, ShieldCheck, Upload, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import './studio.css';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MEDIA_TYPES = [...IMAGE_TYPES, 'video/mp4', 'video/webm', 'application/pdf'];

function getCurrencyOptions() {
  try {
    const codes = Intl.supportedValuesOf('currency');
    const names = new Intl.DisplayNames(['en'], { type: 'currency' });
    const all = new Set([...codes, 'KES', 'USD', 'EUR', 'GBP']);
    return [...all].sort().map(code => ({ code, name: names.of(code) || code }));
  } catch {
    const codes = 'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB FJD FKP GEL GHS GIP GMD GNF GTQ HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'.split(' ');
    return codes.map(code => ({ code, name: code }));
  }
}

const CURRENCY_OPTIONS = getCurrencyOptions();

// Keep catalogue copy consistently capitalized as creators type.
function capitalizeWords(value) {
  return value.replace(/\b\p{L}/gu, letter => letter.toLocaleUpperCase());
}

function capitalizeFirstLetter(value) {
  return value.replace(/^(\s*)(\p{L})/u, (_, whitespace, letter) => whitespace + letter.toLocaleUpperCase());
}

export default function StudioPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [identity, setIdentity] = useState(null);
  const [products, setProducts] = useState([]);
  const productsRef = useRef(products);
  productsRef.current = products;
  const [versionHistory, setVersionHistory] = useState([]);
  const [selectedId, setSelectedId] = useState(params.get('product') || '');
  const [project, setProject] = useState(null);
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [language, setLanguage] = useState('en');
  const [categories, setCategories] = useState([]);
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const [categoryId, setCategoryId] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [lessonEditorOpen, setLessonEditorOpen] = useState(false);
  const [isFree, setIsFree] = useState(false);
  const [lessonTitle, setLessonTitle] = useState('Main content');
  const [lessonIntroduction, setLessonIntroduction] = useState('');
  const [lessonContent, setLessonContent] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [lessonList, setLessonList] = useState([]);
  const [assets, setAssets] = useState([]);
  const [coverUrl, setCoverUrl] = useState('');
  const [watermark, setWatermark] = useState({ enabled: true, opacity: 18, position: 'diagonal' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const coverInput = useRef(null);
  const mediaInput = useRef(null);
  const abortRef = useRef(null);
  const lessonEditor = useEditor({ extensions: [StarterKit, Underline], content: { type: 'doc', content: [{ type: 'paragraph' }] }, immediatelyRender: false });

  const roles = identity?.roles || [];
  const companyAdmin = roles.some(role => ['super_admin', 'platform_admin'].includes(role))
    && (identity?.permissions || []).includes('company_products.manage');
  const creator = roles.includes('creator');

  const refreshProducts = useCallback(async (admin) => {
    const result = await apiRequest(admin ? '/api/admin/company-products' : '/api/creators/tutorials');
    setProducts(result.products || []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const auth = await apiRequest('/api/auth/me');
        const user = auth.user || {};
        if (!active) return;
        setIdentity(user);
        const admin = user.roles?.some(role => ['super_admin', 'platform_admin'].includes(role))
          && user.permissions?.includes('company_products.manage');
        if (!admin && !user.roles?.includes('creator')) throw new Error('Your account does not have Studio permissions.');
        const result = await apiRequest(admin ? '/api/admin/company-products' : '/api/creators/tutorials');
        const categoryResult = await apiRequest(admin ? '/api/admin/company-products/categories' : '/api/creators/tutorials/categories');
        if (active) setCategories(categoryResult.categories || []);
        if (!active) return;
        const list = result.products || [];
        setProducts(list);
        const id = params.get('product') || '';
        setSelectedId(id);
      } catch (err) { if (active) setError(err.message || 'Studio could not be loaded.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [params]);

  const openProject = useCallback(async (id) => {
    if (!id) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/studio/products/' + id);
      const p = result.product || {};
      const item = productsRef.current.find(entry => entry.id === id) || {};
      setProject(p);
      setVersionHistory(result.versions || []);
      setTitle(p.title || '');
      setShortDescription(capitalizeWords(p.shortDescription || ''));
      setDescription(capitalizeFirstLetter(p.description || ''));
      setCoverUrl(p.coverImageUrl || item.cover_image_url || '');
      setCurrency(item.currency_code || 'KES');
      setPrice(item.is_free ? '0' : item.price_minor != null ? String(Number(item.price_minor) / 100) : '');
      setIsFree(Boolean(item.is_free));
      setCategoryId(p.categoryId || item.category_id || '');
      setCategorySearch(categoriesRef.current.find(category => category.id === (p.categoryId || item.category_id))?.name || '');
      setLanguage(p.languageCode || item.language_code || 'en');
      const lesson = result.lessons?.[0];
      setLessonList(result.lessons || []);
      setLessonId(lesson?.id || '');
      setLessonTitle(lesson?.title || 'Main content');
      setLessonIntroduction(lesson?.introduction || '');
      const readText = node => !node || typeof node !== 'object' ? '' : (node.type === 'text' ? (node.text || '') : (Array.isArray(node.content) ? node.content.map(readText).join(node.type === 'paragraph' || node.type === 'heading' ? '\\n' : '') : ''));
      setLessonContent(lesson?.content || readText(lesson?.content_document) || '');
      setAssets([]);
      const savedWatermark = p.studioSettings?.watermark;
      if (savedWatermark) setWatermark({ enabled: savedWatermark.enabled !== false, opacity: Number(savedWatermark.opacity ?? 18), position: savedWatermark.position || 'diagonal' });
      navigate('/studio?product=' + id, { replace: true });
    } catch (err) { setError(err.message || 'This product could not be loaded.'); }
    finally { setBusy(false); }
  }, [navigate]);

  useEffect(() => { if (selectedId && identity) openProject(selectedId); }, [selectedId, identity, openProject]);

  async function openExistingProduct(item) {
    setBusy(true); setError(''); setNotice('');
    try {
      if (item.version_status === 'published') {
        const next = await apiRequest('/api/studio/products/' + item.id + '/versions', { method: 'POST', body: JSON.stringify({}) });
        setNotice(next.created ? 'Version ' + next.versionLabel + ' created as a blank, independent release. Add its own description, cover and lessons; earlier versions remain unchanged.' : 'Your existing draft is ready to edit.');
        await refreshProducts(companyAdmin);
      }
      setProject(null);
      setSelectedId(item.id);
      navigate('/studio?product=' + item.id, { replace: true });
    } catch (err) {
      setError(err.message || 'This product could not be opened for editing.');
    } finally { setBusy(false); }
  }

  async function archiveProduct(item) {
    const confirmed = window.confirm('Remove "' + item.title + '" from the public catalogue? Existing buyers will keep access to the version they purchased.');
    if (!confirmed) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/studio/products/' + item.id, { method: 'DELETE' });
      setProducts(current => current.filter(product => product.id !== item.id));
      if (selectedId === item.id) {
        setSelectedId('');
        setProject(null);
        navigate('/studio', { replace: true });
      }
      setNotice('Product removed from the public catalogue. Historical purchases and purchased versions are preserved.');
    } catch (err) { setError(err.message || 'The product could not be removed.'); }
    finally { setBusy(false); }
  }

  async function createProject(event) {
    event.preventDefault();
    if (title.trim().length < 4 || !shortDescription.trim() || !description.trim()) {
      setError('Enter a title, short catalogue description and product description first.');
      return;
    }
    const amount = Number(price);
    if (companyAdmin && !isFree && (!Number.isFinite(amount) || amount <= 0)) {
      setError('Enter a price greater than zero.');
      return;
    }
    setBusy(true); setError('');
    try {
      const payload = companyAdmin
        ? { title: title.trim(), shortDescription: capitalizeWords(shortDescription.trim()), description: capitalizeFirstLetter(description.trim()), currencyCode: currency, isFree, priceMinor: isFree ? 0 : Math.round(amount * 100), categoryId: categoryId || null, languageCode: language.trim().toLowerCase() }
        : { title: title.trim(), shortDescription: capitalizeWords(shortDescription.trim()), description: capitalizeFirstLetter(description.trim()), categoryId: categoryId || null, languageCode: language.trim().toLowerCase() };
      const created = await apiRequest(companyAdmin ? '/api/admin/company-products' : '/api/creators/tutorials', {
        method: 'POST', body: JSON.stringify(payload),
      });
      const id = created.product.id;
      const lessonPayload = { title: lessonTitle.trim() || 'Main content', introduction: (lessonIntroduction || shortDescription).trim() || 'Main product content', content: '' };
      const lessonResult = await apiRequest(companyAdmin ? '/api/admin/company-products/' + id + '/lessons' : '/api/creators/tutorials/' + id + '/lessons', {
        method: 'POST', body: JSON.stringify(lessonPayload),
      });
      setLessonId(lessonResult.lesson.id);
      setProject({ id, title: created.product.title, shortDescription, description, studioSettings: {}, publisherName: companyAdmin ? 'YB TECH COMPANY' : '' });
      setSelectedId(id);
      setNotice('Draft created. Add the cover and finished product file below.');
      await refreshProducts(companyAdmin);
      navigate('/studio?product=' + id, { replace: true });
    } catch (err) { setError(err.message || 'The product draft could not be created.'); }
    finally { setBusy(false); }
  }

  async function saveDetails() {
    if (!selectedId) return;
    setBusy(true); setError('');
    try {
      await apiRequest('/api/studio/products/' + selectedId + '/metadata', {
        method: 'PATCH',
        body: JSON.stringify({ title: title.trim(), shortDescription: capitalizeWords(shortDescription.trim()), description: capitalizeFirstLetter(description.trim()), languageCode: language.trim().toLowerCase(), categoryId }),
      });
      if (companyAdmin) {
        const amount = Number(price);
        if (!isFree && (!Number.isFinite(amount) || amount <= 0)) throw new Error('Enter a price greater than zero.');
        await apiRequest('/api/admin/company-products/' + selectedId + '/pricing', {
          method: 'PATCH', body: JSON.stringify({ priceMinor: isFree ? 0 : Math.round(amount * 100), currencyCode: currency, isFree }),
        });
      }
      let savedLessonId = lessonId;
      if (!savedLessonId) {
        const lessonResult = await apiRequest('/api/studio/products/' + selectedId + '/lessons', {
          method: 'POST',
          body: JSON.stringify({ title: lessonTitle.trim() || 'Main content', introduction: lessonIntroduction.trim(), contentFormat: 'ebook_page' }),
        });
        savedLessonId = lessonResult.lesson.id;
        setLessonId(savedLessonId);
        setLessonList(current => [...current, lessonResult.lesson]);
      }
      const activeLessonId = savedLessonId;
      if (activeLessonId) {
        const paragraphs = lessonContent.split(/\\r?\\n/).map(line => ({
          type: 'paragraph',
          content: line ? [{ type: 'text', text: line }] : [],
        }));
        await apiRequest('/api/studio/products/' + selectedId + '/lessons/' + activeLessonId + '/document', {
          method: 'PUT',
          body: JSON.stringify({
            title: lessonTitle.trim() || 'Main content',
            introduction: lessonIntroduction.trim(),
            document: { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] },
            contentFormat: 'ebook_page',
          }),
        });
        setLessonList(current => current.map(item => item.id === activeLessonId
          ? { ...item, title: lessonTitle.trim() || 'Main content', introduction: lessonIntroduction.trim(), content: lessonContent }
          : item));
      }
      setNotice('Product details saved.');
      await refreshProducts(companyAdmin);
    } catch (err) { setError(err.message || 'Product details could not be saved.'); }
    finally { setBusy(false); }
  }

  async function addLesson() {
    if (!selectedId) return;
    setBusy(true); setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + selectedId + '/lessons', {
        method: 'POST',
        body: JSON.stringify({ title: 'New lesson', introduction: '', contentFormat: 'ebook_page' }),
      });
      const lesson = result.lesson;
      setLessonList(current => [...current, lesson]);
      setLessonId(lesson.id);
      setLessonTitle(lesson.title);
      setLessonIntroduction('');
      setLessonContent('');
      setNotice('New lesson page added. Add its title and content, then save.');
    } catch (err) { setError(err.message || 'A new lesson could not be added.'); }
    finally { setBusy(false); }
  }

  function selectLesson(id) {
    const lesson = lessonList.find(item => item.id === id);
    if (!lesson) return;
    const readText = node => !node || typeof node !== 'object' ? '' : (node.type === 'text' ? (node.text || '') : (Array.isArray(node.content) ? node.content.map(readText).join(node.type === 'paragraph' || node.type === 'heading' ? '\\n' : '') : ''));
    setLessonId(lesson.id);
    setLessonTitle(lesson.title || '');
    setLessonIntroduction(lesson.introduction || '');
    setLessonContent(lesson.content || readText(lesson.content_document) || '');
  }

  async function uploadCover(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !selectedId) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP cover image smaller than 5 MB.'); return;
    }
    const replacingCover = Boolean(coverUrl);
    setCoverBusy(true); setError(''); setNotice('');
    try {
      const route = companyAdmin ? '/api/admin/company-products/' : '/api/creators/tutorials/';
      const result = await apiRequest(route + selectedId + '/cover-image', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      setCoverUrl(result.coverImage.url);
      setNotice(replacingCover ? 'Cover photo updated successfully.' : 'Cover photo added successfully.');
      // Refreshing the catalogue is secondary: a refresh failure must not turn
      // a successful image upload into a misleading upload error.
      refreshProducts(companyAdmin).catch(err => console.warn('Product list refresh after cover upload failed:', err));
    } catch (err) { setError(err.message || 'Cover photo upload failed.'); }
    finally { setCoverBusy(false); }
  }

  async function ensureLesson() {
    if (lessonId) return lessonId;
    const route = companyAdmin ? '/api/admin/company-products/' : '/api/creators/tutorials/';
    const result = await apiRequest(route + selectedId + '/lessons', {
      method: 'POST',
      body: JSON.stringify({ title: lessonTitle.trim() || 'Main content', introduction: (lessonIntroduction || shortDescription).trim() || 'Main product content', content: '' }),
    });
    setLessonId(result.lesson.id);
    return result.lesson.id;
  }

  async function uploadMedia(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !selectedId) return;
    const isImage = IMAGE_TYPES.includes(file.type);
    const isVideo = ['video/mp4', 'video/webm'].includes(file.type);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const contentType = isPdf ? 'application/pdf' : file.type;
    const max = isVideo ? 500 * 1024 * 1024 : isPdf ? 100 * 1024 * 1024 : 15 * 1024 * 1024;
    if ((!isImage && !isVideo && !isPdf) || file.size < 12 || file.size > max) {
      setError('FILE_VALIDATION_FAILED: Accepted formats are PDF up to 100 MB, MP4/WebM up to 500 MB, or JPEG/PNG/WebP up to 15 MB.');
      return;
    }

    setUploadBusy(true); setUploadProgress(0); setError('');
    const controller = new AbortController(); abortRef.current = controller;
    let uploadId = null;
    let stage = 'LESSON_SETUP';
    let partNumber = 0;
    const describeError = (error) => {
      const message = String(error?.message || error || 'Unknown error').replace(/https?:\/\/[^\s]+/gi, '[URL hidden]').slice(0, 700);
      return message;
    };

    try {
      stage = 'LESSON_SETUP';
      const activeLessonId = await ensureLesson();

      stage = 'UPLOAD_AUTHORIZATION';
      let auth;
      try {
        auth = await apiRequest('/api/studio/products/' + selectedId + '/assets/authorize', {
          method: 'POST', body: JSON.stringify({ fileName: file.name, contentType, size: file.size, lessonId: activeLessonId }),
        });
      } catch (error) {
        throw new Error('UPLOAD_AUTHORIZATION_FAILED: The HOW TO? server could not create a private upload session. ' + describeError(error));
      }
      uploadId = auth.uploadId;
      if (!uploadId) throw new Error('UPLOAD_AUTHORIZATION_INVALID_RESPONSE: The server did not return an upload session ID.');

      const chunkSize = Number(auth.chunkSize) || 8 * 1024 * 1024;
      const partCount = Math.ceil(file.size / chunkSize);
      const parts = [];

      for (let index = 0; index < partCount; index += 1) {
        if (controller.signal.aborted) throw new Error('UPLOAD_CANCELLED: You cancelled the upload.');
        partNumber = index + 1;
        const start = index * chunkSize;
        const end = Math.min(start + chunkSize, file.size);
        let etag = '';
        let uploaded = false;

        for (let attempt = 0; attempt < 3 && !uploaded; attempt += 1) {
          stage = 'PART_URL_SIGNING';
          let signed;
          try {
            signed = await apiRequest('/api/studio/products/' + selectedId + '/assets/' + uploadId + '/parts/' + partNumber + '/sign', { method: 'POST' });
          } catch (error) {
            throw new Error('UPLOAD_PART_SIGNING_FAILED: HOW TO? could not create a secure URL for file part ' + partNumber + '. ' + describeError(error));
          }
          if (!signed?.url) throw new Error('UPLOAD_PART_SIGNING_INVALID_RESPONSE: The server returned no signed URL for file part ' + partNumber + '.');

          stage = 'FILEBASE_TRANSFER';
          let response;
          try {
            response = await fetch(signed.url, {
              method: 'PUT',
              body: file.slice(start, end),
              signal: controller.signal,
            });
          } catch (error) {
            if (controller.signal.aborted) throw new Error('UPLOAD_CANCELLED: You cancelled the upload.');
            const networkMessage = error?.name === 'TypeError'
              ? 'The browser could not read a response from Filebase. This commonly indicates a Filebase CORS/preflight rejection, a blocked network request, or a storage endpoint connection failure.'
              : describeError(error);
            throw new Error('FILEBASE_TRANSFER_NETWORK_FAILED: Filebase did not return an HTTP response for part ' + partNumber + '. ' + networkMessage + ' Check the bucket CORS response and browser Network details.');
          }

          if (!response.ok) {
            let storageMessage = '';
            try { storageMessage = (await response.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 350); } catch {}
            throw new Error('FILEBASE_TRANSFER_REJECTED: Filebase returned HTTP ' + response.status + ' ' + response.statusText + ' for part ' + partNumber + '.' + (storageMessage ? ' Storage response: ' + storageMessage : ''));
          }

          stage = 'ETAG_READ';
          etag = response.headers.get('ETag') || response.headers.get('etag') || '';
          if (!etag) {
            throw new Error('FILEBASE_ETAG_MISSING: Filebase accepted part ' + partNumber + ' but the browser could not read its ETag response header. The bucket CORS ExposeHeaders setting must expose ETag.');
          }
          uploaded = true;
        }

        parts.push({ PartNumber: partNumber, ETag: etag });
        setUploadProgress(Math.round(end / file.size * 100));
      }

      stage = 'UPLOAD_COMPLETION';
      try {
        const completed = await apiRequest('/api/studio/products/' + selectedId + '/assets/complete', {
          method: 'POST', body: JSON.stringify({ uploadId, parts }),
        });
        setAssets(current => [...current, completed.asset || { original_filename: file.name, asset_kind: isPdf ? 'document' : isVideo ? 'video' : 'image' }]);
        setNotice('File uploaded to private storage. Buyer delivery must be enabled and tested before this item can be sold.');
      } catch (error) {
        throw new Error('UPLOAD_COMPLETION_FAILED: Filebase parts may have uploaded, but HOW TO? could not finalize and register the file. ' + describeError(error));
      }
    } catch (err) {
      if (uploadId) {
        stage = 'UPLOAD_CLEANUP';
        await apiRequest('/api/studio/products/' + selectedId + '/assets/' + uploadId + '/cancel', { method: 'POST' }).catch(() => {});
      }
      const message = err?.message || 'Unknown upload error';
      if (message.startsWith('UPLOAD_CANCELLED:')) setError(message);
      else if (/^(UPLOAD_AUTHORIZATION_FAILED|UPLOAD_AUTHORIZATION_INVALID_RESPONSE|UPLOAD_PART_SIGNING_FAILED|UPLOAD_PART_SIGNING_INVALID_RESPONSE|FILEBASE_TRANSFER_NETWORK_FAILED|FILEBASE_TRANSFER_REJECTED|FILEBASE_ETAG_MISSING|UPLOAD_COMPLETION_FAILED|FILE_VALIDATION_FAILED):/.test(message)) setError(message);
      else setError('UPLOAD_FAILED_AT_' + stage + (partNumber ? '_PART_' + partNumber : '') + ': ' + describeError(err));
    } finally {
      setUploadBusy(false);
      abortRef.current = null;
    }
  }

  async function saveWatermark() {
    if (!selectedId) return;
    setBusy(true); setError('');
    try {
      const result = await apiRequest('/api/studio/products/' + selectedId + '/settings', {
        method: 'PATCH',
        body: JSON.stringify({ settings: { watermark: { ...watermark, text: project?.publisherName || (companyAdmin ? 'YB TECH COMPANY' : '') } } }),
      });
      setProject(current => ({ ...current, studioSettings: { ...(current?.studioSettings || {}), ...result.settings } }));
      setNotice('Watermark preferences saved. Applying the watermark to buyer files is a separate delivery milestone.');
    } catch (err) { setError(err.message || 'Watermark settings could not be saved.'); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!companyAdmin || !selectedId || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/api/admin/company-products/' + selectedId + '/publish', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      // A published version is no longer an editable draft. Leave the editor
      // before refreshing the list so it does not reload the closed draft route.
      setSelectedId('');
      setProject(null);
      navigate('/studio', { replace: true });
      await refreshProducts(true);
      setError('');
      setNotice(result.alreadyPublished
        ? 'This product is already published successfully.'
        : 'Product published successfully and is now in the public catalogue.');
    } catch (err) {
      setError(err.message || 'The company product could not be published.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="studio-loading"><LoaderCircle className="spin"/> Preparing your Studio…</div>;
  if (!creator && !companyAdmin) return <main className="studio-access-error"><ShieldCheck size={34}/><h1>Studio access required</h1><p>{error || 'Your account does not have the required permissions.'}</p><Link to="/">Return home</Link></main>;

  if (!selectedId || !project) return <div className="studio-app">
    <header className="studio-header"><Link className="studio-back" to={companyAdmin ? '/admin' : '/creator/dashboard'}><ArrowLeft size={17}/> Dashboard</Link><Link className="studio-wordmark" to="/" aria-label="HOW TO? home"><img src="/logo-light.svg" alt="HOW TO? — Learn, Create, Earn" /><small>STUDIO</small></Link><span className="studio-role">{companyAdmin ? 'YB TECH COMPANY' : 'CREATOR WORKSPACE'}</span></header>
    <main className="studio-library">
      <div className="studio-library-intro"><div><span className="studio-eyebrow">SIMPLE PRODUCT STUDIO</span><h1>Upload your finished work</h1><p>Prepare your eBook or tutorial outside HOW TO?. Add its sales details and upload the finished file here.</p></div></div>
      {error && <div className="studio-feedback error" role="alert">{error}</div>}
      {notice && <div className="studio-feedback success" role="status">{notice}</div>}
      <form className="studio-new-card" onSubmit={createProject}>
        <h2>Product information</h2>
        <label>Product title<input value={title} onChange={e=>setTitle(e.target.value)} minLength={4} maxLength={220} required placeholder="e.g. The complete photography guide"/></label>
        <label>Short catalogue description<input value={shortDescription} onChange={e=>setShortDescription(capitalizeWords(e.target.value))} maxLength={500} required placeholder="A short summary customers see in the catalogue"/></label>
        <label>Product description<textarea value={description} onChange={e=>setDescription(capitalizeFirstLetter(e.target.value))} maxLength={20000} rows={4} required placeholder="Briefly explain what the buyer receives."/></label>
        <label>Product category<input list="studio-product-categories" value={categorySearch} onChange={e=>{const value=e.target.value;setCategorySearch(value);const match=categories.find(category=>category.name.toLowerCase()===value.trim().toLowerCase());setCategoryId(match?.id || '');}} placeholder="Search categories, e.g. Web development" autoComplete="off"/><datalist id="studio-product-categories">{categories.map(category=><option key={category.id} value={category.name}/>)}</datalist>{!categories.length && <small className="studio-helper">Categories are loading or not yet seeded. Refresh after migrations 021 and 022 are applied.</small>}</label>
        {companyAdmin && <label>Content language (ISO language code)<input value={language} onChange={e=>setLanguage(e.target.value.toLowerCase())} minLength={2} maxLength={12} required/></label>}
        <label>Lesson / section title<input value={lessonTitle} onChange={e=>setLessonTitle(e.target.value)} maxLength={220} placeholder="Main eBook or tutorial"/></label>
        <label>Lesson introduction<input value={lessonIntroduction} onChange={e=>setLessonIntroduction(e.target.value)} maxLength={5000} placeholder="Optional short introduction"/></label>
        {companyAdmin ? <><label className="studio-free-toggle"><input type="checkbox" checked={isFree} onChange={e=>setIsFree(e.target.checked)}/><span>This product is free</span></label><div className="studio-price-row">{!isFree && <label>Price<input type="number" min="0.01" step="0.01" value={price} onChange={e=>setPrice(e.target.value)} required placeholder="e.g. 500"/></label>}<label>Price currency<select value={currency} onChange={e=>setCurrency(e.target.value)}>{CURRENCY_OPTIONS.map(item=><option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select></label></div></> : <p className="studio-feedback">Creator pricing and publishing will unlock when creator monetization and payouts are enabled.</p>}
        <button className="studio-primary" disabled={busy}><Plus size={17}/> {busy ? 'Creating…' : 'Create product draft'}</button>
      </form>
      <section className="studio-project-section"><div className="studio-section-heading"><h2>Existing products</h2></div>
        {products.length ? <div className="studio-project-grid">{products.map(item=><article className="studio-project-card" key={item.id}><div className="studio-project-cover">{item.cover_image_url?<img src={item.cover_image_url} alt=""/>:<BookOpen size={28}/>}</div><div className="studio-project-info"><strong>{item.title}</strong><span>{item.version_label ? 'Version ' + item.version_label : item.version_status || item.publication_status || 'Draft'}</span><small>{item.publication_status === 'published' ? 'Live in public catalogue' : 'Not currently published'}</small><div className="studio-project-actions"><button type="button" className="studio-secondary" disabled={busy} onClick={()=>openExistingProduct(item)}>{item.version_status === 'published' ? 'Edit / create new version' : 'Edit draft'}</button><button type="button" className="studio-danger" disabled={busy} onClick={()=>archiveProduct(item)}>Delete</button></div></div></article>)}</div> : <div className="studio-empty"><BookOpen size={32}/><h3>No products yet</h3><p>Create your first product above.</p></div>}
      </section>
    </main>
  </div>;

  if (lessonEditorOpen) return <div className="studio-app studio-lesson-editor-app">
    <header className="studio-header"><button type="button" className="studio-back" onClick={()=>setLessonEditorOpen(false)}><ArrowLeft size={17}/> Back to product</button><Link className="studio-wordmark" to="/" aria-label="HOW TO? home"><img src="/logo-light.svg" alt="HOW TO? — Learn, Create, Earn" /><small>LESSON EDITOR</small></Link><span className="studio-role">FREE PREVIEW CONTENT</span></header>
    <main className="studio-library studio-lesson-editor">
      <div className="studio-library-intro"><div><span className="studio-eyebrow">LESSON CONTENT EDITOR</span><h1>{lessonTitle || 'Untitled lesson'}</h1><p>Write and format the lesson preview. These pages remain free for everyone to read.</p></div></div>
      {error && <div className="studio-feedback error" role="alert">{error}</div>}
      <div className="studio-new-card studio-rich-editor-card">
        <label>Lesson title<input value={lessonTitle} onChange={e=>setLessonTitle(e.target.value)} maxLength={220}/></label>
        <label>Brief introduction<textarea rows={2} value={lessonIntroduction} onChange={e=>setLessonIntroduction(e.target.value)} maxLength={5000}/></label>
        <div className="studio-rich-toolbar" role="toolbar" aria-label="Lesson formatting">
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleBold().run()} aria-label="Bold"><strong>B</strong></button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleItalic().run()} aria-label="Italic"><em>I</em></button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleUnderline().run()} aria-label="Underline"><u>U</u></button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleHeading({level:2}).run()}>Heading</button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleBulletList().run()}>• List</button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().toggleOrderedList().run()}>1. List</button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().undo().run()}>Undo</button>
          <button type="button" onClick={()=>lessonEditor?.chain().focus().redo().run()}>Redo</button>
        </div>
        <EditorContent editor={lessonEditor} className="studio-rich-editor-content"/>
        <div className="studio-lesson-actions">
          <button type="button" className="studio-secondary" onClick={()=>setLessonEditorOpen(false)}>Cancel</button>
          <button type="button" className="studio-primary" disabled={busy || !lessonEditor} onClick={async()=>{
            if(!selectedId || !lessonEditor) return;
            setBusy(true);setError('');
            try {
              let activeLessonId=lessonId;
              if(!activeLessonId){const created=await apiRequest('/api/studio/products/'+selectedId+'/lessons',{method:'POST',body:JSON.stringify({title:lessonTitle.trim()||'New lesson',introduction:lessonIntroduction.trim(),contentFormat:'ebook_page'})});activeLessonId=created.lesson.id;setLessonId(activeLessonId);}
              await apiRequest('/api/studio/products/'+selectedId+'/lessons/'+activeLessonId+'/document',{method:'PUT',body:JSON.stringify({title:lessonTitle.trim()||'Untitled lesson',introduction:lessonIntroduction.trim(),document:lessonEditor.getJSON(),contentFormat:'ebook_page'})});
              setLessonContent(lessonEditor.getText({blockSeparator:'\\n'}));
              setLessonList(current=>current.map(item=>item.id===activeLessonId?{...item,title:lessonTitle,introduction:lessonIntroduction,content_document:lessonEditor.getJSON()}:item));
              setNotice('Lesson content and formatting saved.');
              setLessonEditorOpen(false);
            } catch(err){setError(err.message||'Lesson could not be saved.');}
            finally{setBusy(false);}
          }}><Save size={16}/> {busy?'Saving…':'Save lesson'}</button>
        </div>
      </div>
    </main>
  </div>;

  return <div className="studio-app studio-editor-app">
    <header className="studio-header"><button type="button" className="studio-back" onClick={()=>{setSelectedId('');setProject(null);setError('');navigate('/studio');}}><ArrowLeft size={17}/> All products</button><Link className="studio-wordmark" to="/" aria-label="HOW TO? home"><img src="/logo-light.svg" alt="HOW TO? — Learn, Create, Earn" /><small>STUDIO</small></Link><span className="studio-role">SIMPLE UPLOAD WORKSPACE</span></header>
    <main className="studio-library studio-simple-editor">
      <div className="studio-library-intro"><div><span className="studio-eyebrow">{companyAdmin ? 'COMPANY PRODUCT' : 'CREATOR PRODUCT'} · VERSION {project.versionLabel || '1.0.0'} · DRAFT</span><h1>{title || project.title}</h1><p>Upload the finished work. You do not need to write or edit the tutorial here.</p></div></div>
      {error && <div className="studio-feedback error" role="alert">{error}</div>}
      {notice && <div className="studio-feedback success" role="status">{notice}</div>}
      {versionHistory.length > 0 && <section className="studio-version-history"><div className="studio-section-heading"><h2>Version history</h2><span>Purchased versions stay unchanged</span></div><ol>{versionHistory.map(version=><li key={version.id}><strong>Version {version.version_label || [version.major_version,version.minor_version,version.patch_version].join('.')}</strong><span className={'studio-version-status status-'+version.status}>{version.status}</span><small>{version.published_at ? 'Published ' + new Date(version.published_at).toLocaleDateString() : version.status === 'draft' ? 'Current editable draft' : 'Created ' + new Date(version.created_at).toLocaleDateString()}</small></li>)}</ol><p>Each version is a separate release. Version 2 starts with no copied lessons, cover or description; create its content independently. You may keep the same series title. Earlier versions and their buyers’ lifetime access remain unchanged.</p></section>}
      <section className="studio-simple-grid">
        <div className="studio-new-card">
          <h2>1. Cover photo</h2>
          {coverUrl ? <img className="studio-simple-cover" src={coverUrl} alt="Product cover preview"/> : <div className="studio-simple-cover-placeholder"><ImagePlus size={30}/><span>No cover photo uploaded</span></div>}
          <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={uploadCover}/>
          <button type="button" className="studio-secondary" disabled={coverBusy} onClick={()=>coverInput.current?.click()}><ImagePlus size={16}/> {coverBusy ? 'Uploading…' : 'Choose cover photo'}</button>
        </div>
        <div className="studio-new-card">
          <h2>2. Product details and price</h2>
          <label>Product title<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={220}/></label>
          <label>Short catalogue description<input value={shortDescription} onChange={e=>setShortDescription(capitalizeWords(e.target.value))} maxLength={500}/></label>
          <label>Description<textarea value={description} onChange={e=>setDescription(capitalizeFirstLetter(e.target.value))} rows={4} maxLength={20000}/></label>
          <label>Product category<input list="studio-product-categories" value={categorySearch} onChange={e=>{const value=e.target.value;setCategorySearch(value);const match=categories.find(category=>category.name.toLowerCase()===value.trim().toLowerCase());setCategoryId(match?.id || '');}} placeholder="Search categories, e.g. Web development" autoComplete="off"/><datalist id="studio-product-categories">{categories.map(category=><option key={category.id} value={category.name}/>)}</datalist></label>
          {companyAdmin ? <><label className="studio-watermark-toggle"><input type="checkbox" checked={isFree} onChange={e=>setIsFree(e.target.checked)}/> This product is free</label><div className="studio-price-row">{!isFree && <label>Price<input type="number" min="0.01" step="0.01" value={price} onChange={e=>setPrice(e.target.value)}/></label>}<label>Price currency<select value={currency} onChange={e=>setCurrency(e.target.value)}><option value="KES">KES</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="GBP">GBP</option></select></label></div></> : <p className="studio-feedback">Creator pricing and publishing are currently disabled.</p>}
          <button type="button" className="studio-secondary" onClick={saveDetails} disabled={busy}><Save size={16}/> {busy ? 'Saving…' : 'Save details'}</button>
        </div>
        <div className="studio-new-card">
          <h2>3. Free lesson preview pages</h2>
          <p className="studio-helper">Add as many lesson sections as your tutorial needs. These pages are visible to everyone for free, before purchase. Use line breaks to separate paragraphs. The finished eBook or tutorial file is uploaded separately below.</p>
          {lessonList.length > 0 && <label>Choose a lesson page<select value={lessonId} onChange={e=>selectLesson(e.target.value)}>{lessonList.map((lesson,index)=><option key={lesson.id} value={lesson.id}>{index+1}. {lesson.title}</option>)}</select></label>}
          <label>Lesson title<input value={lessonTitle} onChange={e=>setLessonTitle(e.target.value)} maxLength={220} placeholder="e.g. Introduction"/></label>
          <label>Brief lesson introduction<textarea value={lessonIntroduction} onChange={e=>setLessonIntroduction(e.target.value)} rows={2} placeholder="What this lesson section covers"/></label>
          <p className="studio-helper">Open the dedicated lesson editor to write and format the free preview with headings, bold, italic, underline, lists, and paragraphs.</p>
          <div className="studio-lesson-actions"><button type="button" className="studio-secondary" onClick={()=>{const active=lessonList.find(item=>item.id===lessonId);const savedDocument=active?.content_document;lessonEditor?.commands.setContent(savedDocument?.type==='doc'?savedDocument:{type:'doc',content:lessonContent.split(/\\r?\\n/).map(line=>({type:'paragraph',content:line?[{type:'text',text:line}]:[]}))});setLessonEditorOpen(true);}} disabled={busy}><BookOpen size={16}/> Open lesson editor</button><button type="button" className="studio-secondary" onClick={addLesson} disabled={busy}><Plus size={16}/> Add another lesson</button></div>
          <small className="studio-helper">There is no fixed lesson-page count. Lesson pages are public and free to read.</small>
        </div>
        <div className="studio-new-card studio-upload-card">
          <h2>4. Upload finished eBook / tutorial</h2>
          <p>Choose the complete file you prepared outside HOW TO?.</p>
          <input ref={mediaInput} type="file" accept=".pdf,application/pdf,image/jpeg,image/png,image/webp,video/mp4,video/webm" hidden onChange={uploadMedia}/>
          <button type="button" className="studio-upload-plus" disabled={uploadBusy} onClick={()=>mediaInput.current?.click()}><Plus size={28}/><span>{uploadBusy ? 'Uploading…' : 'Add file'}</span></button>
          <small>PDF up to 100 MB · MP4/WebM up to 500 MB · JPEG/PNG/WebP up to 15 MB</small>
          {uploadBusy && <div className="studio-upload-progress"><span>Secure upload · {uploadProgress}%</span><progress max="100" value={uploadProgress}/><button type="button" onClick={()=>abortRef.current?.abort()}>Cancel upload</button></div>}
          {assets.length > 0 && <ul className="studio-asset-list">{assets.map((asset,index)=><li key={asset.id || index}><Check size={15}/>{asset.original_filename || 'Uploaded file'} <span>{asset.asset_kind}</span></li>)}</ul>}
          <p className="studio-helper">Files are stored privately. Buyer delivery is not yet enabled, so do not publish this product for sale until protected delivery is completed.</p>
        </div>
        <div className="studio-new-card">
          <h2>5. Publisher watermark</h2>
          <label className="studio-watermark-toggle"><input type="checkbox" checked={watermark.enabled} onChange={e=>setWatermark(current=>({...current,enabled:e.target.checked}))}/> Apply publisher watermark</label>
          <label>Opacity: {watermark.opacity}%<input type="range" min="5" max="50" value={watermark.opacity} onChange={e=>setWatermark(current=>({...current,opacity:Number(e.target.value)}))}/></label>
          <label>Placement<select value={watermark.position} onChange={e=>setWatermark(current=>({...current,position:e.target.value}))}><option value="diagonal">Diagonal repeat</option><option value="bottom">Bottom centre</option><option value="top">Top centre</option><option value="corner">Bottom corner</option></select></label>
          <button type="button" className="studio-secondary" onClick={saveWatermark} disabled={busy}><ShieldCheck size={16}/> Save watermark settings</button>
          <small className="studio-coming">Watermark rendering on buyer files remains a separate delivery task.</small>
        </div>
      </section>
      <div className="studio-publish-row">
        <p>{companyAdmin ? 'Publish your YB TECH COMPANY product to the public catalogue. Paid checkout remains separately protected until secure buyer delivery is ready.' : 'Creator publishing remains unavailable until creator payouts are operational.'}</p>
        <button type="button" className="studio-primary" onClick={publish} disabled={busy || !companyAdmin || !selectedId}><Check size={17}/> Publish to public catalogue</button>
      </div>
    </main>
  </div>;
}
