import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Search, ShoppingBag, SlidersHorizontal, X } from 'lucide-react';
import { formatMinorAmount } from '../lib/money';
import ContentReportForm from '../ContentReportForm';
import CopyrightNoticeForm from '../CopyrightNoticeForm';
import PlatformAnnouncement from '../components/PlatformAnnouncement';
import { useLanguage, LanguageSwitcher } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const pageStyle = { maxWidth: 1180, margin: '0 auto', padding: '36px 22px 80px' };
const panelStyle = { background: '#fff', border: '1px solid #e6ebf2', borderRadius: 18, padding: 22, boxShadow: '0 8px 28px rgba(16,36,62,.05)' };
const buttonStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9, padding: '11px 15px', borderRadius: 10, background: '#246bfd', color: '#fff', textDecoration: 'none', border: 0, fontWeight: 700, cursor: 'pointer' };
const mutedStyle = { color: '#65748b', lineHeight: 1.65 };
const controlStyle = { width: '100%', minWidth: 0, padding: '11px 12px', borderRadius: 10, border: '1px solid #dce3ed', background: '#fff', color: '#10243e', font: 'inherit' };
const money = (product, locale = 'en') => product.is_free ? 'Free' : formatMinorAmount(product.price_minor, product.currency_code || 'USD', locale);
function languageLabel(code, locale) {
  if (!code) return '';
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(code) || String(code).toUpperCase(); }
  catch { return String(code).toUpperCase(); }
}


function readDisplayCurrency() {
  try { return window.localStorage.getItem('howto.displayCurrency') || ''; }
  catch { return ''; }
}

function useReferencePricing(sourceCurrencies) {
  const [displayCurrency, setDisplayCurrency] = useState(readDisplayCurrency);
  const [currencies, setCurrencies] = useState([]);
  const [rates, setRates] = useState({});
  const sourceKey = [...new Set(sourceCurrencies.filter(code => /^[A-Z]{3}$/.test(String(code || ''))))].sort().join(',');

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/exchange-rates/currencies`, { headers: { Accept: 'application/json' } })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || payload.success !== true) throw new Error('Currency metadata unavailable');
        return payload.currencies || [];
      })
      .then(items => {
        if (!active) return;
        setCurrencies(items);
        setDisplayCurrency(current => current && items.some(item => item.currency_code === current) ? current : '');
      })
      .catch(() => { if (active) setCurrencies([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      if (displayCurrency) window.localStorage.setItem('howto.displayCurrency', displayCurrency);
      else window.localStorage.removeItem('howto.displayCurrency');
    } catch {}
  }, [displayCurrency]);

  useEffect(() => {
    let active = true;
    const codes = sourceKey.split(',').filter(code => code && code !== displayCurrency);
    if (!displayCurrency || !codes.length) {
      setRates({});
      return () => { active = false; };
    }
    setRates({});
    Promise.all(codes.map(async code => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/exchange-rates?base=${encodeURIComponent(code)}&quote=${encodeURIComponent(displayCurrency)}`, { headers: { Accept: 'application/json' } });
        const payload = await response.json().catch(() => ({}));
        return response.ok && payload.success === true ? [code, payload] : null;
      } catch { return null; }
    })).then(entries => {
      if (active) setRates(Object.fromEntries(entries.filter(Boolean)));
    });
    return () => { active = false; };
  }, [sourceKey, displayCurrency]);

  return { displayCurrency, setDisplayCurrency, currencies, rates };
}

function ReferenceCurrencyPicker({ pricing, t }) {
  return <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>
    {t('store.displayCurrency')}
    <select aria-label={t('store.displayCurrency')} value={pricing.displayCurrency} onChange={event => pricing.setDisplayCurrency(event.target.value)} style={controlStyle}>
      <option value="">{t('store.originalCurrency')}</option>
      {pricing.currencies.map(item => <option key={item.currency_code} value={item.currency_code}>{item.currency_code} — {item.currency_name}</option>)}
    </select>
  </label>;
}

function ApproximatePrice({ item, pricing, locale, t }) {
  const source = String(item.currency_code || '').toUpperCase();
  const target = pricing.displayCurrency;
  if (item.is_free || !target || target === source) return null;
  const reference = pricing.rates[source];
  if (!reference || reference.stale) return <small style={{ ...mutedStyle, fontSize: 11 }}>{t('store.rateUnavailable')}</small>;
  const sourceMeta = pricing.currencies.find(currency => currency.currency_code === source);
  const targetMeta = pricing.currencies.find(currency => currency.currency_code === target);
  if (!sourceMeta || !targetMeta) return null;
  const sourceMinor = Number(item.price_minor);
  const convertedMinor = Math.round(sourceMinor * Number(reference.rate) * (10 ** (Number(targetMeta.decimal_places) - Number(sourceMeta.decimal_places))));
  if (!Number.isSafeInteger(convertedMinor) || convertedMinor < 0) return null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(reference.effectiveAt));
  const fetchedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(reference.fetchedAt));
  return <div style={{ display: 'grid', gap: 3 }}>
    <small style={{ color: '#2458ae', fontWeight: 700 }}>{t('store.approximatePrice')}: {formatMinorAmount(String(convertedMinor), target, locale)}</small>
    <small style={{ ...mutedStyle, fontSize: 11 }}>{t('store.rateAsOf').replace('{date}', date).replace('{source}', reference.source)}</small>
    <small style={{ ...mutedStyle, fontSize: 11 }}>{t('store.rateUpdated').replace('{date}', fetchedDate)}</small>
    <small style={{ ...mutedStyle, fontSize: 11 }}>{t('store.rateDisclosure')}</small>
  </div>;
}

const versionName = version => version.version_label || `${version.major_version}.${version.minor_version}.${version.patch_version}`;
function setSeoMetadata({ title, description, canonical, image, type = 'website' }) {
  if (typeof document === 'undefined') return;
  document.title = title;
  const setMeta = (key, value, attribute = 'name') => {
    let element = document.head.querySelector('meta[' + attribute + '="' + key + '"]');
    if (!value) { element?.remove(); return; }
    if (!element) { element = document.createElement('meta'); element.setAttribute(attribute, key); document.head.appendChild(element); }
    element.setAttribute('content', value);
  };
  setMeta('description', description); setMeta('og:type', type, 'property'); setMeta('og:site_name', 'HOW TO?', 'property');
  setMeta('og:title', title, 'property'); setMeta('og:description', description, 'property'); setMeta('og:url', canonical, 'property'); setMeta('og:image', image, 'property');
  setMeta('twitter:card', image ? 'summary_large_image' : 'summary'); setMeta('twitter:title', title); setMeta('twitter:description', description); setMeta('twitter:image', image);
  let link = document.head.querySelector('link[rel="canonical"]');
  if (canonical) {
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
    link.href = canonical;
  } else {
    link?.remove();
  }
}
function siteCanonical(path) {
  const configured = String(import.meta.env.VITE_SITE_URL || '').trim();
  if (!configured) return '';
  try {
    const url = new URL(configured);
    const isLocalDevelopment = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(isLocalDevelopment && url.protocol === 'http:')) return '';
    return new URL(path, url.origin).href;
  } catch { return ''; }
}


async function publicRequest(path) {
  const response = await fetch(`${API_BASE_URL}/api/catalogue${path}`, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'The catalogue request failed.');
  return payload;
}

function StoreHeader() {
  const { t } = useLanguage();
  return <header style={{ borderBottom: '1px solid #e9edf3', background: '#fff' }}><div style={{ ...pageStyle, paddingTop: 18, paddingBottom: 18, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}><Link to="/" style={{ color: '#10243e', fontWeight: 900, fontSize: 20, textDecoration: 'none' }}>HOW TO<span style={{ color: '#246bfd' }}>?</span></Link><nav aria-label={t('store.storeNavigation')} style={{ display: 'flex', gap: 16, alignItems: 'center' }}><Link to="/catalogue" style={{ color: '#246bfd', fontWeight: 700 }}>{t('nav.discover')}</Link><LanguageSwitcher/><Link to="/sign-in" style={{ color: '#10243e' }}>{t('nav.signIn')}</Link></nav></div></header>;
}

function CataloguePage() {
  const { t, locale } = useLanguage();
  useEffect(() => { setSeoMetadata({ title: 'Discover Practical Tutorials and Guides | HOW TO?', description: t('store.description'), canonical: siteCanonical('/catalogue') }); }, [locale, t]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [facets, setFacets] = useState({ languages: [], currencies: [] });
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('');
  const [ownerType, setOwnerType] = useState('');
  const [priceType, setPriceType] = useState('');
  const [currency, setCurrency] = useState('');
  const [sort, setSort] = useState('recommended');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const pricing = useReferencePricing(products.map(product => product.currency_code));

  useEffect(() => {
    let active = true;
    Promise.all([publicRequest('/categories'), publicRequest('/filters')])
      .then(([categoryData, filterData]) => {
        if (!active) return;
        setCategories(categoryData.categories || []);
        setFacets(filterData.filters || { languages: [], currencies: [] });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '12', sort, locale });
    if (search.trim()) params.set('search', search.trim());
    if (category) params.set('category', category);
    if (language) params.set('language', language);
    if (ownerType) params.set('owner_type', ownerType);
    if (priceType) params.set('price_type', priceType);
    if (currency) params.set('currency', currency);
    publicRequest(`/?${params.toString()}`)
      .then(data => {
        if (!active) return;
        setProducts(data.products || []);
        setPagination(data.pagination || { pages: 1, total: 0 });
        setStatus('ready');
      })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [page, search, category, language, ownerType, priceType, currency, sort, refresh, locale]);

  const activeFilterCount = [search.trim(), category, language, ownerType, priceType, currency].filter(Boolean).length;
  const clearFilters = () => {
    setSearch('');
    setCategory('');
    setLanguage('');
    setOwnerType('');
    setPriceType('');
    setCurrency('');
    setSort('recommended');
    setPage(1);
  };

  return <><StoreHeader/><PlatformAnnouncement/><main id="main-content" tabIndex="-1" style={pageStyle}>
    <div style={{ marginBottom: 28 }}><div style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1.4, fontSize: 12 }}>{t('store.eyebrow')}</div><h1 style={{ color: '#10243e', fontSize: 'clamp(32px,5vw,48px)', margin: '10px 0' }}>{t('store.title')}</h1><p style={mutedStyle}>{t('store.description')}</p></div>
    <section aria-label={t('store.searchFilters')} style={{ ...panelStyle, marginBottom: 26 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid #dce3ed', borderRadius: 10, padding: '0 12px', marginBottom: 16 }}><Search size={18} aria-hidden="true"/><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>{t('store.searchProducts')}</span><input aria-label={t('store.searchProducts')} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder={t('store.searchPlaceholder')} style={{ width: '100%', minWidth: 0, border: 0, outline: 0, padding: 13, font: 'inherit' }}/></label>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#10243e', fontWeight: 800 }}><SlidersHorizontal size={17}/> {t('store.refine')}</div><button type="button" onClick={clearFilters} disabled={!activeFilterCount && sort === 'recommended'} style={{ border: 0, background: 'transparent', color: '#2458ae', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}><X size={15}/> {t('store.clearFilters')}</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 12 }}>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.category')}<select aria-label={t('store.category')} value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} style={controlStyle}><option value="">{t('store.allCategories')}</option>{categories.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.language')}<select aria-label={t('store.language')} value={language} onChange={e => { setLanguage(e.target.value); setPage(1); }} style={controlStyle}><option value="">{t('store.allLanguages')}</option>{facets.languages.map(code => <option key={code} value={code}>{new Intl.DisplayNames([locale], { type: 'language' }).of(code) || code.toUpperCase()}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.publisher')}<select aria-label={t('store.publisher')} value={ownerType} onChange={e => { setOwnerType(e.target.value); setPage(1); }} style={controlStyle}><option value="">{t('store.allPublishers')}</option><option value="company">{t('store.originals')}</option><option value="creator">{t('store.independentCreators')}</option></select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.price')}<select aria-label={t('store.price')} value={priceType} onChange={e => { setPriceType(e.target.value); setPage(1); }} style={controlStyle}><option value="">{t('store.allPrices')}</option><option value="free">{t('store.free')}</option><option value="paid">{t('store.paid')}</option></select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.currency')}<select aria-label={t('store.currency')} value={currency} onChange={e => { setCurrency(e.target.value); setPage(1); }} style={controlStyle}><option value="">{t('store.allCurrencies')}</option>{facets.currencies.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
        <ReferenceCurrencyPicker pricing={pricing} t={t}/>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>{t('store.sortBy')}<select aria-label={t('store.sortBy')} value={sort} onChange={e => { setSort(e.target.value); setPage(1); }} style={controlStyle}><option value="recommended">{t('store.recommendedSales')}</option><option value="newest">{t('store.newest')}</option><option value="oldest">{t('store.oldest')}</option><option value="title_asc">{t('store.titleAZ')}</option><option value="price_low" disabled={!currency}>{t('store.priceLow')}</option><option value="price_high" disabled={!currency}>{t('store.priceHigh')}</option></select></label>
      </div>
      {(sort === 'price_low' || sort === 'price_high') && <p role="status" style={{ ...mutedStyle, fontSize: 12, marginBottom: 0 }}>{t('store.currencyCompare').replace('{currency}', currency)}</p>}
    </section>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}><div><h2 style={{ color: '#10243e', margin: 0 }}>{t('store.exploreLearning')}</h2><span style={{ ...mutedStyle, fontSize: 13 }}>{pagination.total} {t('store.publishedProducts')} · {sort === 'recommended' ? t('store.rankPurchases') : t('store.sortSelection')}</span></div></div>
    {status === 'loading' && <p role="status" style={mutedStyle}>{t('store.loading')}</p>}
    {status === 'error' && <div role="alert" style={{ ...panelStyle, color: '#9b2525' }}>{error} <button style={{ ...buttonStyle, marginLeft: 12 }} onClick={() => setRefresh(value => value + 1)}>{t('store.tryAgain')}</button></div>}
    {status === 'ready' && products.length === 0 && <div style={panelStyle}><BookOpen size={26}/><h3>{t('store.noProducts')}</h3><p style={mutedStyle}>{t('store.tryFilters')}</p><button type="button" onClick={clearFilters} style={buttonStyle}>{t('store.clearFilters')}</button></div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 18 }}>
      {products.map(product => <article key={product.id} style={{ ...panelStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {product.cover_image_url && <img src={product.cover_image_url} alt={`Cover for ${product.title}`} loading="lazy" decoding="async" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 12 }}/>}
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>{(product.categories || []).map(item => <span key={item.id} style={{ background: '#eef4ff', color: '#2458ae', borderRadius: 99, padding: '5px 9px', fontSize: 12 }}>{item.name}</span>)}{product.language_code && <span style={{ background: '#f2f4f7', color: '#475467', borderRadius: 99, padding: '5px 9px', fontSize: 12 }}>{t('store.contentLanguage')}: {languageLabel(product.language_code, locale)}</span>}{Number(product.paid_sales) > 0 && <span style={{ background: '#eaf7ef', color: '#17663a', borderRadius: 99, padding: '5px 9px', fontSize: 12 }}>{t('store.purchasedByLearners')}</span>}</div>
        <h3 style={{ color: '#10243e', fontSize: 20, margin: 0 }}>{product.title}</h3>
        <p style={{ ...mutedStyle, margin: 0, flex: 1 }}>{product.short_description || product.description || t('store.practicalResource')}</p>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><strong style={{ color: '#10243e', fontSize: 18 }}>{money(product, locale)}</strong><span style={{ color: '#65748b', fontSize: 12 }}>{product.owner_type === 'company' ? t('store.originals') : t('store.creatorResource')}</span></div>
        <ApproximatePrice item={product} pricing={pricing} locale={locale} t={t}/>
        <Link to={`/products/${encodeURIComponent(product.slug)}`} style={buttonStyle}>{t('store.viewDetails')} <ArrowRight size={16}/></Link>
      </article>)}
    </div>
    {pagination.pages > 1 && <nav aria-label={t('store.cataloguePages')} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, marginTop: 28 }}><button style={{ ...buttonStyle, opacity: page <= 1 ? .5 : 1 }} disabled={page <= 1} onClick={() => setPage(value => value - 1)}>{t('store.previous')}</button><span aria-live="polite">{t('store.page')} {page} {t('store.of')} {pagination.pages}</span><button style={buttonStyle} disabled={page >= pagination.pages} onClick={() => setPage(value => value + 1)}>{t('store.next')}</button></nav>}
  </main></>;
}

function ProductReviews({ slug }) {
  const { t } = useLanguage();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/reviews/products/${encodeURIComponent(slug)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'Reviews are unavailable.');
        return payload;
      })
      .then(payload => { if (active) { setData(payload); setStatus('ready'); } })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [slug, locale]);

  return <section style={{ ...panelStyle, marginTop: 20 }} aria-labelledby="product-reviews-heading">
    <h2 id="product-reviews-heading" style={{ color: '#10243e' }}>{t('store.learnerReviews')}</h2>
    {status === 'loading' && <p role="status" style={mutedStyle}>{t('store.loadingReviews')}</p>}
    {status === 'error' && <p style={mutedStyle}>{t('store.reviewsUnavailable')}</p>}
    {status === 'ready' && <>
      <p style={{ ...mutedStyle, marginTop: 0 }}><strong style={{ color: '#10243e', fontSize: 24 }}>{Number(data?.summary?.average_rating || 0).toFixed(2)} / 5</strong> · {Number(data?.summary?.review_count || 0)} verified-purchase review(s)</p>
      {data.reviews.length ? <div style={{ display: 'grid', gap: 14 }}>
        {data.reviews.map(review => <article key={review.id} style={{ borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
          <div aria-label={review.rating + ' out of 5 stars'} style={{ color: '#a66a00', fontWeight: 800 }}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} <span style={{ color: '#65748b', fontWeight: 500 }}>{review.rating}/5 · {t('store.verifiedPurchaser')}</span></div>
          {review.title && <h3 style={{ color: '#10243e', margin: '8px 0' }}>{review.title}</h3>}
          {review.review_text && <p style={mutedStyle}>{review.review_text}</p>}
          <ContentReportForm targetType="review" targetId={review.id} targetLabel="review"/>
          {review.creator_response && <div style={{ background: '#f4f7fb', borderRadius: 10, padding: 12 }}><strong>{t('store.creatorResponse')}</strong><p style={{ ...mutedStyle, marginBottom: 0 }}>{review.creator_response}</p></div>}
        </article>)}
      </div> : <p style={mutedStyle}>No reviews yet. {t('store.verifiedPurchaser')}s can share their experience from their learning library.</p>}
    </>}
  </section>;
}

function ProductPresentation({ data, pricing }) {
  const { t, locale } = useLanguage();
  const [shareStatus, setShareStatus] = useState('');
  useEffect(() => { const product = data.product; setSeoMetadata({ title: product.title + ' | HOW TO?', description: String(product.short_description || product.description || 'Explore this practical learning resource on HOW TO?').slice(0, 300), canonical: siteCanonical('/products/' + encodeURIComponent(product.slug)), image: product.cover_image_url || '', type: 'product' }); }, [data]);
  const versions = data.versions?.length ? data.versions : [{
    id: data.product.version_id, version_label: data.product.version_label,
    major_version: data.product.major_version, minor_version: data.product.minor_version,
    patch_version: data.product.patch_version, price_minor: data.product.price_minor,
    currency_code: data.product.currency_code, is_free: data.product.is_free,
    lessons: data.lessons || [],
  }];
  const [selectedVersionId, setSelectedVersionId] = useState(versions[0].id);
  const selectedVersion = versions.find(version => version.id === selectedVersionId) || versions[0];
  const lessons = selectedVersion.lessons || [];
  return <>
    <section style={{ ...panelStyle, padding: 'clamp(22px,5vw,48px)' }}>
      {data.product.cover_image_url && <img src={data.product.cover_image_url} alt={`Cover for ${data.product.title}`} fetchPriority="high" decoding="async" style={{ display: 'block', width: '100%', maxHeight: 420, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 14, marginBottom: 26 }}/>}
      <div style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1.2, fontSize: 12 }}>{data.product.owner_type === 'company' ? t('store.companyOriginal') : t('store.independentCreator')}</div>
      {data.product.creator_profile_id && data.product.creator_public_name && <p style={{ ...mutedStyle, margin: '0 0 10px' }}>{t('store.by')} <Link to={`/creators/${data.product.creator_profile_id}`} style={{ color: '#2458ae', fontWeight: 700 }}>{data.product.creator_public_name}</Link></p>}
      <h1 style={{ color: '#10243e', fontSize: 'clamp(32px,5vw,48px)', margin: '12px 0' }}>{data.product.title}</h1>
      <p style={{ ...mutedStyle, fontSize: 18 }}>{data.product.short_description || data.product.description}</p>
      {data.product.language_code && <p style={{ ...mutedStyle, fontSize: 13 }}>{t('store.contentLanguage')}: {languageLabel(data.product.language_code, locale)}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 14, marginTop: 24, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 7, color: '#65748b', fontSize: 13, fontWeight: 700 }} htmlFor="product-version-select">{t('store.chooseVersion')}
          <select id="product-version-select" value={selectedVersion.id} onChange={event => setSelectedVersionId(event.target.value)} style={controlStyle}>
            {versions.map(version => <option key={version.id} value={version.id}>{t('store.version')} {versionName(version)} · {money(version, locale)}</option>)}
          </select>
        </label>
        <div aria-live="polite"><span style={{ display: 'block', color: '#65748b', fontSize: 12 }}>{t('store.selectedPrice')}</span><strong style={{ fontSize: 26, color: '#10243e' }}>{money(selectedVersion, locale)}</strong><span style={{ display: 'block', color: '#65748b', fontSize: 12 }}>{t('store.version')} {versionName(selectedVersion)}</span><ApproximatePrice item={selectedVersion} pricing={pricing} locale={locale} t={t}/></div>
        <ReferenceCurrencyPicker pricing={pricing} t={t}/>
        <button type="button" onClick={async () => {
          const shareUrl = API_BASE_URL + '/api/catalogue/share/' + encodeURIComponent(data.product.slug);
          try {
            if (navigator.share) await navigator.share({ title: data.product.title, url: shareUrl });
            else if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(shareUrl); setShareStatus(t('store.socialCopied')); }
            else setShareStatus(t('store.shareThisLink') + ' ' + shareUrl);
          } catch (error) { if (error.name !== 'AbortError') setShareStatus(t('store.shareUnavailable')); }
        }} style={{ ...buttonStyle, background: '#eef4ff', color: '#2458ae' }}>{t('store.shareProduct')}</button>
        {selectedVersion.is_free
          ? <button type="button" disabled style={{ ...buttonStyle, opacity: .55 }} title={t('store.freeComing')}><ShoppingBag size={17}/> {t('store.freeComing')}</button>
          : <Link to={`/checkout?product=${encodeURIComponent(data.product.slug)}&version=${encodeURIComponent(selectedVersion.id)}`} style={buttonStyle}><ShoppingBag size={17}/> {t('store.continueCheckout')}</Link>}
      </div>
      {shareStatus && <p role="status" style={mutedStyle}>{shareStatus}</p>}
      <p role="note" style={{ ...mutedStyle, marginTop: 18, padding: 14, borderRadius: 10, background: '#fff8e8', border: '1px solid #f0dfb5' }}>{t('store.finalPurchases')}</p>
      <p style={{ ...mutedStyle, fontSize: 13, marginBottom: 0 }}>{t('store.exactVersionAccess')}</p>
      <ContentReportForm targetType="product" targetId={data.product.id} targetLabel="product"/>
      <CopyrightNoticeForm targetType="product" targetId={data.product.id}/>
    </section>
    <section style={{ ...panelStyle, marginTop: 20 }}>
      <h2 style={{ color: '#10243e' }}>{t('store.whatLearn')} {versionName(selectedVersion)}</h2>
      <p style={mutedStyle}>{t('store.structuredLessons').replace('{count}', String(lessons.length))}</p>
      {lessons.length ? <ol style={{ paddingLeft: 22, lineHeight: 2 }}>{lessons.map(lesson => <li key={lesson.id}><strong>{lesson.title}</strong>{lesson.introduction && <div style={mutedStyle}>{lesson.introduction}</div>}{lesson.estimated_minutes != null && <small style={mutedStyle}> · {lesson.estimated_minutes} {t('store.estimatedMinutes')}</small>}</li>)}</ol> : <p style={mutedStyle}>{t('store.noLessonOutline')}</p>}
      <p style={mutedStyle}>{t('store.contentAfterPurchase')}</p>
    </section>
    <ProductReviews slug={data.product.slug} />
  </>;
}

function ProductDetailPage() {
  const { t, locale } = useLanguage();
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const pricing = useReferencePricing(data ? (data.versions || []).map(version => version.currency_code).concat(data.product?.currency_code || []) : []);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    publicRequest(`/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`)
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [slug]);
  return <><StoreHeader/><main id="main-content" tabIndex="-1" style={pageStyle}><Link to="/catalogue" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#2458ae', marginBottom: 24 }}><ArrowLeft size={16}/> {t('store.backCatalogue')}</Link>
    {status === 'loading' && <p role="status">{t('store.loadingProduct')}</p>}
    {status === 'error' && <div role="alert" style={panelStyle}>{error}</div>}
    {status === 'ready' && data && <ProductPresentation key={data.product.id} data={data} pricing={pricing}/>}
  </main></>;
}

export default function StorefrontPage() {
  const { slug } = useParams();
  return slug ? <ProductDetailPage/> : <CataloguePage/>;
}
