import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatMinorAmount } from '../lib/money';
import ContentReportForm from '../ContentReportForm';
import CopyrightNoticeForm from '../CopyrightNoticeForm';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function CreatorProfilePage() {
  const { t, locale } = useLanguage();
  const { creatorId } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setStatus('loading');
    fetch(`${API_BASE_URL}/api/catalogue/creators/${encodeURIComponent(creatorId)}?locale=${encodeURIComponent(locale)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || t('creatorProfile.loadError'));
        return payload;
      })
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message || t('creatorProfile.loadError')); setStatus('error'); } });
    return () => { active = false; };
  }, [creatorId, locale, t]);

  return <main id="main-content" tabIndex="-1" className="creator-public-page">
    <header className="creator-public-header"><Link to="/" className="workspace-brand">HOW TO<span>?</span></Link><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><LanguageSwitcher /><Link to="/catalogue" className="button button-secondary">{t('creatorProfile.explore')}</Link></div></header>
    <div className="creator-public-content">
      <Link to="/catalogue" className="back-link">{t('creatorProfile.backCatalogue')}</Link>
      {status === 'loading' && <p role="status">{t('creatorProfile.loading')}</p>}
      {status === 'error' && <div className="workspace-feedback error" role="alert">{error}</div>}
      {status === 'ready' && data && <>
        <section aria-labelledby="creator-public-name" className="workspace-panel creator-public-hero">
          <span className="workspace-kicker">{t('creatorProfile.approvedCreator')}</span>
          <h1 id="creator-public-name">{data.creator.public_name}</h1>
          {data.creator.country_code && <p>{data.creator.country_code}</p>}
          {data.creator.biography && <p>{data.creator.biography}</p>}
          <ContentReportForm targetType="creator" targetId={data.creator.id} targetLabel={t('creatorProfile.reportTarget')}/>
          <CopyrightNoticeForm targetType="creator" targetId={data.creator.id}/>
        </section>
        <section aria-label={t('creatorProfile.publishedResources')} className="creator-public-products">
          <div><span className="workspace-kicker">{t('creatorProfile.publishedResources')}</span><h2>{t('creatorProfile.createdBy')} {data.creator.public_name}</h2></div>
          {data.products.length ? <div className="creator-public-grid">{data.products.map(product => <article className="workspace-panel creator-public-product" key={product.id}>
            {product.cover_image_url && <img src={product.cover_image_url} alt={t('creatorProfile.coverFor') + ' ' + product.title} loading="lazy"/>}
            <h3>{product.title}</h3>
            {product.short_description && <p>{product.short_description}</p>}
            <div className="workspace-data-row"><span>{t('creatorProfile.version')} {product.version_label}</span><strong>{product.is_free ? t('creatorProfile.free') : formatMinorAmount(product.price_minor, product.currency_code, locale)}</strong></div>
            <Link className="button button-primary" to={`/products/${product.slug}`}>{t('creatorProfile.viewTutorial')}</Link>
          </article>)}</div> : <p className="workspace-empty">{t('creatorProfile.noTutorials')}</p>}
        </section>
      </>}
    </div>
  </main>;
}
