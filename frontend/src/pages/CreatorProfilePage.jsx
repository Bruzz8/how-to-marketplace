import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatMinorAmount } from '../lib/money';
import ContentReportForm from '../ContentReportForm';
import CopyrightNoticeForm from '../CopyrightNoticeForm';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function CreatorProfilePage() {
  const { creatorId } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setStatus('loading');
    fetch(`${API_BASE_URL}/api/catalogue/creators/${encodeURIComponent(creatorId)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'Creator profile could not be loaded.');
        return payload;
      })
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message || 'Creator profile could not be loaded.'); setStatus('error'); } });
    return () => { active = false; };
  }, [creatorId]);

  return <main id="main-content" tabIndex="-1" className="creator-public-page">
    <header className="creator-public-header"><Link to="/" className="workspace-brand">HOW TO<span>?</span></Link><Link to="/catalogue" className="button button-secondary">Explore tutorials</Link></header>
    <div className="creator-public-content">
      <Link to="/catalogue" className="back-link">← Back to catalogue</Link>
      {status === 'loading' && <p role="status">Loading creator profile…</p>}
      {status === 'error' && <div className="workspace-feedback error" role="alert">{error}</div>}
      {status === 'ready' && data && <>
        <section className="workspace-panel creator-public-hero">
          <span className="workspace-kicker">APPROVED INDEPENDENT CREATOR</span>
          <h1>{data.creator.public_name}</h1>
          {data.creator.country_code && <p>{data.creator.country_code}</p>}
          {data.creator.biography && <p>{data.creator.biography}</p>}
          <ContentReportForm targetType="creator" targetId={data.creator.id} targetLabel="creator profile"/>
          <CopyrightNoticeForm targetType="creator" targetId={data.creator.id}/>
        </section>
        <section className="creator-public-products">
          <div><span className="workspace-kicker">PUBLISHED LEARNING RESOURCES</span><h2>Created by {data.creator.public_name}</h2></div>
          {data.products.length ? <div className="creator-public-grid">{data.products.map(product => <article className="workspace-panel creator-public-product" key={product.id}>
            {product.cover_image_url && <img src={product.cover_image_url} alt={`Cover for ${product.title}`} loading="lazy"/>}
            <h3>{product.title}</h3>
            {product.short_description && <p>{product.short_description}</p>}
            <div className="workspace-data-row"><span>Version {product.version_label}</span><strong>{product.is_free ? 'Free' : formatMinorAmount(product.price_minor, product.currency_code)}</strong></div>
            <Link className="button button-primary" to={`/products/${product.slug}`}>View tutorial</Link>
          </article>)}</div> : <p className="workspace-empty">This creator has no published tutorials yet.</p>}
        </section>
      </>}
    </div>
  </main>;
}
