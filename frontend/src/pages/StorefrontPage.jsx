import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Search, ShoppingBag, SlidersHorizontal, X } from 'lucide-react';
import { formatMinorAmount } from '../lib/money';
import SupportRequestWidget from '../components/SupportRequestWidget';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const pageStyle = { maxWidth: 1180, margin: '0 auto', padding: '36px 22px 80px' };
const panelStyle = { background: '#fff', border: '1px solid #e6ebf2', borderRadius: 18, padding: 22, boxShadow: '0 8px 28px rgba(16,36,62,.05)' };
const buttonStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9, padding: '11px 15px', borderRadius: 10, background: '#246bfd', color: '#fff', textDecoration: 'none', border: 0, fontWeight: 700, cursor: 'pointer' };
const mutedStyle = { color: '#65748b', lineHeight: 1.65 };
const controlStyle = { width: '100%', minWidth: 0, padding: '11px 12px', borderRadius: 10, border: '1px solid #dce3ed', background: '#fff', color: '#10243e', font: 'inherit' };
const money = product => product.is_free ? 'Free' : formatMinorAmount(product.price_minor, product.currency_code || 'USD');
const versionName = version => version.version_label || `${version.major_version}.${version.minor_version}.${version.patch_version}`;

async function reviewRequest(slug, options = {}) { const response = await fetch(`${API_BASE_URL}/api/reviews/${encodeURIComponent(slug)}`, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.message || 'The review request failed.'); return payload; }

async function publicRequest(path) {
  const response = await fetch(`${API_BASE_URL}/api/catalogue${path}`, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'The catalogue request failed.');
  return payload;
}

function StoreHeader() {
  return <header style={{ borderBottom: '1px solid #e9edf3', background: '#fff' }}><div style={{ ...pageStyle, paddingTop: 18, paddingBottom: 18, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}><Link to="/" style={{ color: '#10243e', fontWeight: 900, fontSize: 20, textDecoration: 'none' }}>HOW TO<span style={{ color: '#246bfd' }}>?</span></Link><nav aria-label="Store navigation" style={{ display: 'flex', gap: 16, alignItems: 'center' }}><Link to="/catalogue" style={{ color: '#246bfd', fontWeight: 700 }}>Discover</Link><Link to="/sign-in" style={{ color: '#10243e' }}>Sign in</Link></nav></div></header>;
}

function CataloguePage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [facets, setFacets] = useState({ languages: [], currencies: [] });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('');
  const [ownerType, setOwnerType] = useState('');
  const [priceType, setPriceType] = useState('');
  const [currency, setCurrency] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [freeProduct, setFreeProduct] = useState(null);
  const [freeEmail, setFreeEmail] = useState('');
  const [freeBusy, setFreeBusy] = useState(false);
  const [freeError, setFreeError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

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
    const params = new URLSearchParams({ page: String(page), limit: '12', sort });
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
  }, [page, search, category, language, ownerType, priceType, currency, sort, refresh]);

  async function claimFreeProduct(event) {
    event.preventDefault();
    if (!freeProduct || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(freeEmail.trim())) {
      setFreeError('Enter a valid email address for your purchase access.');
      return;
    }
    setFreeBusy(true);
    setFreeError('');
    try {
      const response = await fetch(API_BASE_URL + '/api/checkout/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(), Accept: 'application/json' },
        body: JSON.stringify({ email: freeEmail.trim().toLowerCase(), productId: freeProduct.id, productVersionId: freeProduct.version_id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'Free access could not be prepared.');
      const access = Array.isArray(payload.buyerAccess) ? payload.buyerAccess[0] : null;
      if (payload.free !== true || !access?.token) throw new Error('The free order was created, but its secure access link was not returned. Please use purchase recovery with your email and order reference.');
      window.sessionStorage.setItem('hto_buyer_access', access.token);
      window.location.assign('/purchase-access');
    } catch (err) {
      setFreeError(err.message || 'Free access could not be prepared. Please try again.');
      setFreeBusy(false);
    }
  }

  const activeFilterCount = [search.trim(), category, language, ownerType, priceType, currency].filter(Boolean).length;
  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setCategory('');
    setLanguage('');
    setOwnerType('');
    setPriceType('');
    setCurrency('');
    setSort('newest');
    setPage(1);
  };

  return <><StoreHeader/><main style={pageStyle}>
    <div style={{ marginBottom: 28 }}><div style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1.4, fontSize: 12 }}>THE HOW TO? LIBRARY</div><h1 style={{ color: '#10243e', fontSize: 'clamp(32px,5vw,48px)', margin: '10px 0' }}>Find knowledge that moves you.</h1><p style={mutedStyle}>Explore practical tutorials and guides from HOW TO? and approved independent creators.</p></div>
    <section aria-label="Search and filter learning products" style={{ ...panelStyle, marginBottom: 26 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid #dce3ed', borderRadius: 10, padding: '0 12px', marginBottom: 16 }}><Search size={18} aria-hidden="true"/><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Search products</span><input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="Search tutorials and guides" style={{ width: '100%', minWidth: 0, border: 0, outline: 0, padding: 13, font: 'inherit' }}/></label>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#10243e', fontWeight: 800 }}><SlidersHorizontal size={17}/> Refine your results</div><button type="button" onClick={clearFilters} disabled={!activeFilterCount && sort === 'recommended'} style={{ border: 0, background: 'transparent', color: '#2458ae', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}><X size={15}/> Clear filters</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 12 }}>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Category<select aria-label="Filter by category" value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} style={controlStyle}><option value="">All categories</option>{categories.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Language<select aria-label="Filter by language" value={language} onChange={e => { setLanguage(e.target.value); setPage(1); }} style={controlStyle}><option value="">All languages</option>{facets.languages.map(code => <option key={code} value={code}>{code.toUpperCase()}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Publisher<select aria-label="Filter by publisher" value={ownerType} onChange={e => { setOwnerType(e.target.value); setPage(1); }} style={controlStyle}><option value="">All publishers</option><option value="company">HOW TO? originals</option><option value="creator">Independent creators</option></select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Price<select aria-label="Filter by price" value={priceType} onChange={e => { setPriceType(e.target.value); setPage(1); }} style={controlStyle}><option value="">All prices</option><option value="free">Free</option><option value="paid">Paid</option></select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Currency<select aria-label="Filter by currency" value={currency} onChange={e => { setCurrency(e.target.value); setPage(1); }} style={controlStyle}><option value="">All currencies</option>{facets.currencies.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 6, color: '#65748b', fontSize: 13 }}>Sort by<select aria-label="Sort catalogue" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }} style={controlStyle}><option value="newest">Newest first</option><option value="recommended">Recommended · paid purchases</option><option value="oldest">Oldest first</option><option value="title_asc">Title · A to Z</option><option value="price_low" disabled={!currency}>Price · low to high</option><option value="price_high" disabled={!currency}>Price · high to low</option></select></label>
      </div>
      {(sort === 'price_low' || sort === 'price_high') && <p role="status" style={{ ...mutedStyle, fontSize: 12, marginBottom: 0 }}>Prices are compared only within {currency}; products in different currencies are never mixed in a price ranking.</p>}
    </section>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}><div><h2 style={{ color: '#10243e', margin: 0 }}>Explore learning</h2><span style={{ ...mutedStyle, fontSize: 13 }}>{pagination.total} published product(s) · {sort === 'recommended' ? 'ranked by paid purchases' : 'sorted by your selection'}</span></div></div>
    {status === 'loading' && <p role="status" style={mutedStyle}>Loading the catalogue…</p>}
    {status === 'error' && <div role="alert" style={{ ...panelStyle, color: '#9b2525' }}>{error} <button style={{ ...buttonStyle, marginLeft: 12 }} onClick={() => setRefresh(value => value + 1)}>Try again</button></div>}
    {status === 'ready' && products.length === 0 && <div style={panelStyle}><BookOpen size={26}/><h3>No matching products found</h3><p style={mutedStyle}>Try changing or clearing one or more filters. New tutorials and guides will appear here when they are published.</p><button type="button" onClick={clearFilters} style={buttonStyle}>Clear filters</button></div>}
    <div className="catalogue-product-grid">
      {products.map(product => {
        const rating = Number(product.average_rating || 0);
        const reviewCount = Number(product.review_count || 0);
        const ratingLabel = reviewCount > 0 ? `${rating.toFixed(1)} out of 5 from ${reviewCount} verified review${reviewCount === 1 ? '' : 's'}` : 'No customer ratings yet';
        return <article key={product.id} className="catalogue-product-card">
          <Link className="catalogue-product-image-link" to={`/products/${encodeURIComponent(product.slug)}`} aria-label={`View ${product.title}`}>
            {product.cover_image_url ? <img className="catalogue-product-cover" src={product.cover_image_url} alt={`Cover for ${product.title}`} loading="lazy" decoding="async"/> : <div className="catalogue-product-cover catalogue-cover-placeholder"><BookOpen size={34}/><span>HOW TO?</span></div>}
          </Link>
          <div className="catalogue-product-card-body">
            <h3 className="catalogue-product-title">{product.title}</h3>
            <p className="catalogue-product-description">{product.short_description || product.description || 'A practical learning resource.'}</p>
            {product.is_free ? <button type="button" className="catalogue-buy-link catalogue-buy-combined" onClick={() => { setFreeProduct(product); setFreeEmail(''); setFreeError(''); }} aria-label={`Get free access to ${product.title}`}><strong>Free</strong><span>Get free access</span><ArrowRight size={15}/></button> : <Link className="catalogue-buy-link catalogue-buy-combined" to={`/products/${encodeURIComponent(product.slug)}`} aria-label={`Buy ${product.title} for ${money(product)}`}><strong>{money(product)}</strong><span>Buy</span><ArrowRight size={15}/></Link>}
            <Link className="catalogue-rating" to={`/products/${encodeURIComponent(product.slug)}#reviews`} aria-label={`${ratingLabel}. View or write a review`} title="View or write a review">
              <span className="catalogue-rating-stars" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <span key={index} className={index < Math.round(rating) ? 'is-filled' : ''}>★</span>)}</span>
              <span className="catalogue-rating-count">{reviewCount > 0 ? `(${reviewCount.toLocaleString()})` : '(0)'}</span>
              {reviewCount > 0 && <span className="catalogue-rating-average">{rating.toFixed(1)}</span>}
            </Link>
            <div className="catalogue-publisher"><span>PUBLISHED BY</span><strong>{product.publisher_name || (product.owner_type === 'company' ? 'YB TECH COMPANY' : 'Independent creator')}</strong></div>
          </div>
        </article>;
      })}
    </div>
    {freeProduct && <div role="presentation" onClick={event => { if (event.target === event.currentTarget && !freeBusy) setFreeProduct(null); }} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,20,38,.62)', display: 'grid', placeItems: 'center', padding: 18 }}>
      <section role="dialog" aria-modal="true" aria-labelledby="free-access-title" style={{ width: 'min(100%,460px)', background: '#fff', borderRadius: 18, padding: 24, boxShadow: '0 24px 70px rgba(0,0,0,.25)' }}>
        <button type="button" onClick={() => setFreeProduct(null)} disabled={freeBusy} aria-label="Close" style={{ float: 'right', border: 0, background: 'transparent', fontSize: 22, cursor: 'pointer' }}>×</button>
        <div style={{ color: '#16845b', fontWeight: 800, fontSize: 12, letterSpacing: 1 }}>FREE PRODUCT</div>
        <h2 id="free-access-title" style={{ color: '#10243e', margin: '8px 0' }}>Get instant access</h2>
        <p style={mutedStyle}>{freeProduct.title} is free. Enter your email so we can attach the access record to you and help you recover it later.</p>
        <form onSubmit={claimFreeProduct} style={{ display: 'grid', gap: 12 }}>
          <label htmlFor="free-access-email" style={{ color: '#65748b', fontSize: 13, fontWeight: 700 }}>Email address</label>
          <input id="free-access-email" type="email" autoComplete="email" required maxLength={254} value={freeEmail} onChange={event => setFreeEmail(event.target.value)} placeholder="you@example.com" style={controlStyle}/>
          {freeError && <p role="alert" style={{ color: '#a12626', fontSize: 13, margin: 0 }}>{freeError}</p>}
          <button type="submit" disabled={freeBusy || !freeEmail.trim()} style={buttonStyle}>{freeBusy ? 'Preparing your access…' : 'Continue to free access'}</button>
          <small style={mutedStyle}>No payment or Paystack checkout. You will go straight to your purchase access page.</small>
        </form>
      </section>
    </div>}
    {pagination.pages > 1 && <nav aria-label="Catalogue pages" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, marginTop: 28 }}><button style={{ ...buttonStyle, opacity: page <= 1 ? .5 : 1 }} disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button><span aria-live="polite">Page {page} of {pagination.pages}</span><button style={buttonStyle} disabled={page >= pagination.pages} onClick={() => setPage(value => value + 1)}>Next</button></nav>}
  </main><SupportRequestWidget/></>;
}

function lessonPreviewText(lesson) {
  if (typeof lesson.content === 'string' && lesson.content.trim()) return lesson.content;
  const chunks = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text' && typeof node.text === 'string') chunks.push(node.text);
    if (node.type === 'hardBreak') chunks.push('\n');
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child);
      if (['paragraph','heading','listItem','blockquote'].includes(node.type)) chunks.push('\n\n');
    }
  };
  walk(lesson.content_document);
  return chunks.join('').trim();
}

function ProductPresentation({ data }) {
  const versions = data.versions?.length ? data.versions : [{
    id: data.product.version_id, version_label: data.product.version_label,
    major_version: data.product.major_version, minor_version: data.product.minor_version,
    patch_version: data.product.patch_version, price_minor: data.product.price_minor,
    currency_code: data.product.currency_code, is_free: data.product.is_free,
    lessons: data.lessons || [],
  }];
  const [selectedVersionId, setSelectedVersionId] = useState(versions[0].id);
  const [customerEmail, setCustomerEmail] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutKey, setCheckoutKey] = useState('');
  const [reviews, setReviews] = useState([]);
  const [reviewSummary, setReviewSummary] = useState({ averageRating: 0, reviewCount: 0 });
  const [reviewStatus, setReviewStatus] = useState('loading');
  const [reviewMessage, setReviewMessage] = useState('');
  useEffect(() => {
    let active = true;
    reviewRequest(data.product.slug).then(result => {
      if (!active) return;
      setReviews(result.reviews || []);
      setReviewSummary(result.summary || { averageRating: 0, reviewCount: 0 });
      setReviewStatus('ready');
    }).catch(error => {
      if (active) { setReviewMessage(error.message); setReviewStatus('error'); }
    });
    return () => { active = false; };
  }, [data.product.slug]);
  const selectedVersion = versions.find(version => version.id === selectedVersionId) || versions[0];
  const lessons = selectedVersion.lessons || [];
  const canCheckoutProduct = data.product.owner_type === 'company' || selectedVersion.is_free === true;
  async function beginCheckout(event) {
    event.preventDefault();
    setCheckoutError('');
    const email = customerEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setCheckoutError('Enter a valid email address.'); return; }
    setCheckoutBusy(true);
    const key = checkoutKey || crypto.randomUUID();
    setCheckoutKey(key);
    try {
      const response = await fetch(API_BASE_URL + '/api/checkout/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, Accept: 'application/json' },
        body: JSON.stringify({ email, productId: data.product.id, productVersionId: selectedVersion.id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'We could not start your payment.');
      if (payload.free === true) {
        const access = Array.isArray(payload.buyerAccess) ? payload.buyerAccess[0] : null;
        if (!access?.token) throw new Error('Your free order was created, but we could not prepare its secure access link. Please use purchase recovery with your email and order reference.');
        window.sessionStorage.setItem('hto_buyer_access', access.token);
        window.location.assign('/purchase-access');
        return;
      }
      if (!payload.authorizationUrl || !payload.authorizationUrl.startsWith('https://checkout.paystack.com/')) throw new Error('Paystack did not return a valid secure checkout link.');
      window.location.assign(payload.authorizationUrl);
    } catch (error) {
      setCheckoutError(error.message || 'Checkout could not be started.');
      setCheckoutBusy(false);
    }
  }
  return <>
    <section style={{ ...panelStyle, padding: 'clamp(22px,5vw,48px)' }}>
      {data.product.cover_image_url && <img src={data.product.cover_image_url} alt={`Cover for ${data.product.title}`} fetchPriority="high" decoding="async" style={{ display: 'block', width: '100%', maxHeight: 420, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 14, marginBottom: 26 }}/>}
      <div style={{ color: '#246bfd', fontWeight: 800, letterSpacing: 1.2, fontSize: 12 }}>{data.product.owner_type === 'company' ? 'YB TECH COMPANY ORIGINAL' : 'INDEPENDENT CREATOR'}</div><p className="catalogue-detail-publisher">Published by <strong>{data.product.publisher_name || (data.product.owner_type === 'company' ? 'YB TECH COMPANY' : 'Independent creator')}</strong></p>
      <h1 style={{ color: '#10243e', fontSize: 'clamp(32px,5vw,48px)', margin: '12px 0' }}>{data.product.title}</h1>
      <p style={{ ...mutedStyle, fontSize: 18 }}>{data.product.short_description || data.product.description}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 14, marginTop: 24, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 7, color: '#65748b', fontSize: 13, fontWeight: 700 }} htmlFor="product-version-select">Choose a published version
          <select id="product-version-select" value={selectedVersion.id} onChange={event => { setSelectedVersionId(event.target.value); setCheckoutKey(''); setCheckoutError(''); }} style={controlStyle}>
            {versions.map(version => <option key={version.id} value={version.id}>Version {versionName(version)} · {money(version)}</option>)}
          </select>
        </label>
        <div aria-live="polite"><span style={{ display: 'block', color: '#65748b', fontSize: 12 }}>Selected version price</span><strong style={{ fontSize: 26, color: '#10243e' }}>{money(selectedVersion)}</strong><span style={{ display: 'block', color: '#65748b', fontSize: 12 }}>Version {versionName(selectedVersion)}</span></div>
        {canCheckoutProduct ? <form onSubmit={beginCheckout} style={{ display: 'grid', gap: 8 }}>
          <label htmlFor="checkout-customer-email" style={{ color: '#65748b', fontSize: 12, fontWeight: 700 }}>Email for your purchase</label>
          <input id="checkout-customer-email" type="email" autoComplete="email" required maxLength={254} value={customerEmail} onChange={event => setCustomerEmail(event.target.value)} placeholder="you@example.com" style={controlStyle}/>
          <button type="submit" disabled={checkoutBusy || !customerEmail.trim()} style={{ ...buttonStyle, opacity: checkoutBusy ? .7 : 1 }}><ShoppingBag size={17}/>{checkoutBusy ? (selectedVersion.is_free ? 'Preparing free access…' : 'Connecting to Paystack…') : (selectedVersion.is_free ? 'Get free access' : 'Continue to secure payment')}</button>
          {checkoutError && <p role="alert" style={{ color: '#a12626', fontSize: 13, margin: 0 }}>{checkoutError}</p>}
          <small style={mutedStyle}>{selectedVersion.is_free ? 'No payment required. Your purchase access opens immediately.' : 'Secure payment powered by Paystack. Lifetime access is granted after payment verification.'}</small>
        </form> : <div style={{ display: 'grid', gap: 8 }}>
          <button type="button" disabled className="catalogue-checkout-disabled"><ShoppingBag size={17}/>{data.product.owner_type === 'creator' ? 'Creator sales opening later' : 'Free access opening soon'}</button>
          {data.product.owner_type === 'creator' && <small style={mutedStyle}>Creator publishing and sales will be enabled after HOW TO? monetization and creator payment systems are ready.</small>}
        </div>}
      </div>
      <p role="note" style={{ ...mutedStyle, marginTop: 18, padding: 14, borderRadius: 10, background: '#fff8e8', border: '1px solid #f0dfb5' }}>{data.purchasePolicy?.notice || 'All purchases are final. Please review the product description and version carefully before paying. No refunds are offered after purchase.'}</p>
      <p style={{ ...mutedStyle, fontSize: 13, marginBottom: 0 }}>Your purchase will grant lifetime access to the exact version selected. Later major versions are separate purchases.</p>
    </section>
    <section id="reviews" className="product-reviews-section">
      <div className="product-reviews-heading"><div><span className="product-reviews-eyebrow">CUSTOMER FEEDBACK</span><h2>Ratings &amp; reviews</h2></div><div className="product-reviews-score"><strong>{reviewSummary.reviewCount ? Number(reviewSummary.averageRating).toFixed(1) : '—'}</strong><span className="catalogue-rating-stars">{Array.from({length:5},(_,i)=><span key={i} className={i < Math.round(Number(reviewSummary.averageRating || 0)) ? 'is-filled' : ''}>★</span>)}</span><small>{reviewSummary.reviewCount} verified review{reviewSummary.reviewCount === 1 ? '' : 's'}</small></div></div>
      {reviewStatus === 'loading' && <p className="product-review-muted">Loading customer reviews…</p>}
      {reviewStatus === 'error' && <p className="product-review-error" role="alert">{reviewMessage}</p>}
      {reviewStatus === 'ready' && (reviews.length ? <div className="product-review-list">{reviews.map(review=><article className="product-review-item" key={review.id}><div className="product-review-item-top"><strong>{review.reviewerLabel || 'Verified buyer'}</strong><span className="catalogue-rating-stars">{Array.from({length:5},(_,i)=><span key={i} className={i < review.rating ? 'is-filled' : ''}>★</span>)}</span></div>{review.title && <h3>{review.title}</h3>}{review.reviewText && <p>{review.reviewText}</p>}<small>Verified purchase · {new Date(review.reviewedAt).toLocaleDateString()}</small></article>)}</div> : <p className="product-review-muted">No reviews yet. Be the first verified customer to share your experience.</p>)}
      <p className="product-review-muted">Verified customers can leave a rating and review from their purchase access page after buying this product.</p>
    </section>
    <section style={{ ...panelStyle, marginTop: 20 }}>
      <Link to={`/products/${encodeURIComponent(data.product.slug)}/lessons`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, color: '#10243e', textDecoration: 'none', fontWeight: 800 }}>
        <span>Lessons <small style={{ color: '#16845b', fontWeight: 700 }}>· Free access</small></span><span style={{ color: '#2458ae', display: 'inline-flex', alignItems: 'center', gap: 6 }}>View lessons <ArrowRight size={17}/></span>
      </Link>
      <p style={{ ...mutedStyle, marginBottom: 0 }}>Explore the lesson pages before buying. The lesson previews are free; payment is only for the finished product file.</p>
    </section>
  </>;
}

function ProductLessonsPage() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    publicRequest(`/${encodeURIComponent(slug)}`)
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [slug]);
  const lessons = data?.lessons || [];
  return <><StoreHeader/><main style={pageStyle}>
    <Link to={`/products/${encodeURIComponent(slug)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#2458ae', marginBottom: 24 }}><ArrowLeft size={16}/> Back to product</Link>
    {status === 'loading' && <p role="status">Loading free lessons…</p>}
    {status === 'error' && <div role="alert" style={panelStyle}>{error}</div>}
    {status === 'ready' && data && <section style={panelStyle}>
      <h1 style={{ color: '#10243e', marginTop: 0 }}>{data.product.title} · Lessons</h1>
      <p style={mutedStyle}>These lesson pages are free for everyone to read. They show what the finished eBook or tutorial covers. Purchase is only required for the main product file.</p>
      {lessons.length ? <div style={{ display: 'grid', gap: 18 }}>{lessons.map((lesson,index) => {
        const preview = lessonPreviewText(lesson);
        return <article key={lesson.id} style={{ borderTop: '1px solid #e5eaf1', paddingTop: 18 }}>
          <h2 style={{ color: '#10243e', fontSize: 21 }}>{index + 1}. {lesson.title}</h2>
          {lesson.introduction && <p style={mutedStyle}>{lesson.introduction}</p>}
          {preview ? <div style={{ color: '#35445a', lineHeight: 1.8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{preview}</div> : <p style={mutedStyle}>This lesson preview has not been added yet.</p>}
        </article>;
      })}</div> : <p style={mutedStyle}>The creator has not added lesson pages yet.</p>}
    </section>}
  </main><SupportRequestWidget/></>;
}

function ProductDetailPage() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setStatus('loading');
    publicRequest(`/${encodeURIComponent(slug)}`)
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [slug]);
  return <><StoreHeader/><main style={pageStyle}><Link to="/catalogue" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#2458ae', marginBottom: 24 }}><ArrowLeft size={16}/> Back to catalogue</Link>
    {status === 'loading' && <p role="status">Loading product…</p>}
    {status === 'error' && <div role="alert" style={panelStyle}>{error}</div>}
    {status === 'ready' && data && <ProductPresentation key={data.product.id} data={data}/>}
  </main><SupportRequestWidget/></>;
}

export default function StorefrontPage() {
  const { slug } = useParams();
  const location = useLocation();
  if (location.pathname.endsWith('/lessons')) return <ProductLessonsPage/>;
  return slug ? <ProductDetailPage/> : <CataloguePage/>;
}
