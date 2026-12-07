import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Bell, BookOpen, CheckCircle2, ChevronRight, CircleHelp,
  GraduationCap, Library, LockKeyhole, LogOut, Menu, ShieldCheck,
  Sparkles, X
} from 'lucide-react';
import { apiRequest, preflightEmail } from './lib/api';
import { LanguageProvider, LanguageSwitcher, useLanguage } from './lib/LanguageContext';
import { authClient, authConfigured } from './lib/auth';
import AdminDashboard from './pages/AdminDashboard';
import CreatorDashboard from './pages/CreatorDashboard';
import CreatorProfilePage from './pages/CreatorProfilePage';
import LegalDocumentPage from './pages/LegalDocumentPage';
import AdminLegalDocumentsPage from './pages/AdminLegalDocumentsPage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import PrivacyControlsPage from './pages/PrivacyControlsPage';
import SupportPage from './pages/SupportPage';
import AdminSupportPage from './pages/AdminSupportPage';
import AdminOrderOperationsPage from './pages/AdminOrderOperationsPage';
import AdminAuditLogsPage from './pages/AdminAuditLogsPage';
import ProductRequestsPage from './pages/ProductRequestsPage';
import AdminProductRequestsPage from './pages/AdminProductRequestsPage';
import AdminAnalyticsPage from './pages/AdminAnalyticsPage';
import AdminJobsPage from './pages/AdminJobsPage';
import AdminUsersPage from './pages/AdminUsersPage';
import AdminPrivacyRequestsPage from './pages/AdminPrivacyRequestsPage';
import NotificationCenterPage from './pages/NotificationCenterPage';
import CookieConsentManager from './CookieConsentManager';
import PlatformAnnouncement from './components/PlatformAnnouncement';
import CheckoutPage from './pages/CheckoutPage';
import PaymentStatusPage from './pages/PaymentStatusPage';
import CreatorTutorials from './pages/CreatorTutorials';
import StorefrontPage from './pages/StorefrontPage';
import { CustomerAccessPage, CustomerAccessRecoveryPage, CustomerLibraryPage, CustomerReaderPage } from './pages/CustomerAccessPages';

const AuthContext = createContext({ session: null, isPending: true, refreshSession: async () => null });

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const supportEmail = String(import.meta.env.VITE_SUPPORT_EMAIL || '').trim();
const validSupportEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail) ? supportEmail : '';

function trustedSocialUrl(value, allowedHosts) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname.toLowerCase()) || url.username || url.password) {
      return '';
    }
    return url.href;
  } catch {
    return '';
  }
}

const socialContacts = [
  { label: 'Telegram', url: trustedSocialUrl(import.meta.env.VITE_TELEGRAM_URL, ['t.me', 'telegram.me']) },
  { label: 'Instagram', url: trustedSocialUrl(import.meta.env.VITE_INSTAGRAM_URL, ['instagram.com', 'www.instagram.com']) },
  { label: 'Facebook', url: trustedSocialUrl(import.meta.env.VITE_FACEBOOK_URL, ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.me']) },
].filter(contact => contact.url);


function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isPending, setIsPending] = useState(Boolean(authConfigured));

  useEffect(() => {
    let active = true;
    if (!authClient) {
      setIsPending(false);
      return () => { active = false; };
    }

    authClient.getSession()
      .then(result => {
        if (!active) return;
        setSession(result?.data?.user ? result.data : null);
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setIsPending(false);
      });

    return () => { active = false; };
  }, []);

  async function refreshSession() {
    if (!authClient) return null;
    const result = await authClient.getSession();
    const nextSession = result?.data?.user ? result.data : null;
    setSession(nextSession);
    return nextSession;
  }

  return (
    <AuthContext.Provider value={{ session, isPending, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

function Brand({ light = false }) {
  return (
    <Link className={`brand ${light ? 'brand-light' : ''}`} to="/" aria-label="HOW TO? home">
      <span className="brand-mark">H</span>
      <span className="brand-word">HOW TO<span>?</span></span>
    </Link>
  );
}

function Header() {
  const { t } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const menuToggleRef = useRef(null);
  const { session } = useContext(AuthContext);
  const signedIn = Boolean(session?.user);

  useEffect(() => {
    let active = true;
    if (!signedIn) {
      setUnreadCount(0);
      return () => { active = false; };
    }
    apiRequest('/api/notifications/unread-count')
      .then(result => { if (active) setUnreadCount(Number(result.unreadCount || 0)); })
      .catch(() => { if (active) setUnreadCount(0); });
    return () => { active = false; };
  }, [signedIn]);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <button className="mobile-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-controls="main-navigation" aria-expanded={menuOpen} ref={menuToggleRef} onKeyDown={event => { if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuToggleRef.current?.focus(); } }} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav id="main-navigation" className={`main-nav ${menuOpen ? 'nav-open' : ''}`} aria-label="Main navigation" onKeyDown={event => { if (event.key === 'Escape') { setMenuOpen(false); menuToggleRef.current?.focus(); } }}>
          <LanguageSwitcher className="nav-language-switcher" />
          <Link to="/catalogue" onClick={() => setMenuOpen(false)}>{t('nav.discover')}</Link>
          <a href="/#how-it-works" onClick={() => setMenuOpen(false)}>{t('nav.howItWorks')}</a>
          <a href="/#creators" onClick={() => setMenuOpen(false)}>{t('nav.forCreators')}</a>
          {signedIn ? (
            <>
              <Link className="nav-notifications" to="/notifications" onClick={() => setMenuOpen(false)} aria-label={'Notifications' + (unreadCount ? ', ' + unreadCount + ' unread' : '')}>
                <Bell size={16}/> {t('nav.notifications')} {unreadCount > 0 && <span className="nav-notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </Link>
              <Link className="nav-primary" to="/account" onClick={() => setMenuOpen(false)}>{t('nav.myAccount')} <ArrowRight size={16} /></Link>
            </>
          ) : (
            <>
              <Link className="nav-login" to="/sign-in" onClick={() => setMenuOpen(false)}>{t('nav.signIn')}</Link>
              <Link className="nav-primary" to="/sign-up" onClick={() => setMenuOpen(false)}>{t('nav.creatorSignUp')} <ArrowRight size={16} /></Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const { t } = useLanguage();
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div><Brand light /><p>{t('footer.tagline')}<br />{t('footer.tagline2')}</p></div>
        <div className="footer-links"><span>{t('footer.explore')}</span><a href="/#discover">{t('footer.discover')}</a><Link to="/sign-up">{t('footer.apply')}</Link><Link to="/sign-in">{t('footer.signIn')}</Link><Link to="/support">{t('footer.support')}</Link><Link to="/requests">{t('footer.request')}</Link></div>
        <div className="footer-links"><span>{t('footer.policies')}</span><Link to="/legal/terms_of_service">{t('footer.terms')}</Link><Link to="/legal/privacy_policy">{t('footer.privacy')}</Link><Link to="/legal/creator_agreement">{t('footer.creatorAgreement')}</Link><Link to="/privacy-controls">{t('footer.privacyControls')}</Link><Link to="/legal/content_policy">{t('footer.contentPolicy')}</Link><Link to="/legal/cookie_policy">{t('footer.cookiePolicy')}</Link><Link to="/legal/refund_policy">{t('footer.noRefund')}</Link></div>
        <div className="footer-links footer-contact"><span>{t('footer.contact')}</span>{validSupportEmail && <a href={`mailto:${validSupportEmail}`}>Email support</a>}{socialContacts.map(contact => <a key={contact.label} href={contact.url} target="_blank" rel="noopener noreferrer">{contact.label}</a>)}<a href="/#how-it-works">How it works</a>{!validSupportEmail && socialContacts.length === 0 && <small>{t('footer.contactSoon')}</small>}</div>
      </div>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} YB TECH COMPANY. {t('footer.rights')}</span><span>{t('footer.everywhere')}</span></div>
    </footer>
  );
}

function HomePage() {
  const { t } = useLanguage();
  return (
    <>
      <Header />
      <PlatformAnnouncement />
      <main id="main-content" tabIndex="-1">
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><Sparkles size={14} /> {t('home.eyebrow')}</div>
            <h1>{t('home.titleFirst')}<br /><span>{t('home.titleSecond')}</span> {t('home.titleThird')}</h1>
            <p className="hero-description">{t('home.description')}</p>
            <div className="hero-actions"><Link className="button button-primary" to="/sign-up">{t('home.becomeCreator')} <ArrowRight size={17} /></Link><a className="button button-secondary" href="#how-it-works">{t('home.seeHow')}</a></div>
            <div className="hero-proof"><span><CheckCircle2 size={16} /> {t('home.learnAtPace')}</span><span><ShieldCheck size={16} /> {t('home.secureAccess')}</span></div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="visual-orbit orbit-one"></div><div className="visual-orbit orbit-two"></div>
            <div className="visual-core"><div className="core-icon"><BookOpen size={43} strokeWidth={1.5} /></div><span>{t('home.knowledgeUnlocked')}</span><strong>{t('home.nextSkill')}<br />{t('home.startsHere')}</strong></div>
            <div className="floating-card card-top"><span className="float-icon"><GraduationCap size={19} /></span><div><strong>{t('home.learnPurpose')}</strong><small>{t('home.stepGuidance')}</small></div></div>
            <div className="floating-card card-bottom"><span className="float-icon float-icon-blue"><Library size={19} /></span><div><strong>{t('home.learningLibrary')}</strong><small>{t('home.accessWhatOwn')}</small></div></div>
            <div className="visual-dot dot-one"></div><div className="visual-dot dot-two"></div>
          </div>
        </section>

        <section className="value-strip" id="discover">
          <div><span className="value-number">01</span><div><strong>{t('home.practicalTitle')}</strong><small>{t('home.practicalDesc')}</small></div></div>
          <div><span className="value-number">02</span><div><strong>{t('home.clearTitle')}</strong><small>{t('home.clearDesc')}</small></div></div>
          <div><span className="value-number">03</span><div><strong>{t('home.lifetimeTitle')}</strong><small>{t('home.lifetimeDesc')}</small></div></div>
        </section>

        <section className="section-how" id="how-it-works">
          <div className="section-heading"><div className="eyebrow">{t('home.betterWay')}</div><h2>{t('home.sectionTitle')}<br /><span>{t('home.sectionTitleAccent')}</span></h2><p>{t('home.sectionDesc')}</p></div>
          <div className="steps-grid">
            <article className="step-card"><span className="step-index">01</span><div className="step-icon"><CircleHelp size={23} /></div><h3>{t('home.findAnswer')}</h3><p>{t('home.findAnswerDesc')}</p></article>
            <article className="step-card"><span className="step-index">02</span><div className="step-icon"><LockKeyhole size={23} /></div><h3>{t('home.secureAccessTitle')}</h3><p>{t('home.secureAccessDesc')}</p></article>
            <article className="step-card"><span className="step-index">03</span><div className="step-icon"><GraduationCap size={23} /></div><h3>{t('home.learnPaceTitle')}</h3><p>{t('home.learnPaceDesc')}</p></article>
          </div>
        </section>

        <section className="creator-band" id="creators"><div><div className="eyebrow eyebrow-light">{t('home.shareKnowledge')}</div><h2>{t('home.widerReach')}<br />{t('home.deservesReach')}</h2><p>{t('home.creatorDesc')}</p></div><div className="creator-side"><span className="creator-symbol"><GraduationCap size={35} /></span><strong>{t('home.creatorAudience')}<br />{t('home.creatorAudience2')}</strong><span className="coming-soon">{t('home.reviewRequired')}</span></div></section>
      </main>
      <Footer />
    </>
  );
}

function AuthLayout({ eyebrow, title, description, children, alternate }) {
  const { t } = useLanguage();
  return (
    <main id="main-content" tabIndex="-1" className="auth-shell">
      <div className="auth-aside"><Brand light /><div className="auth-aside-content"><div className="eyebrow eyebrow-light">{t("auth.asideEyebrow")}</div><h1>{t("auth.asideTitle1")}<br />{t("auth.asideTitle2")}<br /><span>{t("auth.asideTitle3")}</span></h1><p>{t("auth.asideDesc")}</p><div className="auth-aside-note"><ShieldCheck size={18} /> {t("auth.securePowered")}</div></div><span className="aside-foot">HOW TO? · YB TECH COMPANY</span></div>
      <section className="auth-main"><div className="auth-form-wrap"><div className="auth-top-actions"><Link to="/" className="back-link"><ChevronRight size={15} className="back-chevron" /> {t("auth.backHome")}</Link><LanguageSwitcher/></div><div className="auth-heading"><div className="eyebrow">{eyebrow}</div><h2>{title}</h2><p>{description}</p></div>{children}<div className="auth-alternate">{alternate}</div><p className="auth-legal">{t("auth.legal")}</p></div></section>
    </main>
  );
}

function AuthNotice({ type = 'error', children }) {
  if (!children) return null;
  return <div className={`form-notice notice-${type}`} role={type === 'error' ? 'alert' : 'status'}>{type === 'success' && <CheckCircle2 size={17} />}{children}</div>;
}

function SignInPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshSession } = useContext(AuthContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const verificationNotice = location.state?.verificationNotice || '';

  if (!authConfigured) return <AuthLayout eyebrow={t("auth.accountAccess")} title={t("auth.signIn")} description={t("auth.accessAccount")}><AuthNotice>Authentication is not configured yet. Add VITE_NEON_AUTH_URL to frontend/.env and restart the frontend.</AuthNotice></AuthLayout>;

  async function handleSubmit(event) {
    event.preventDefault(); setError('');
    if (!EMAIL_FORMAT_RE.test(email.trim())) { setError('Enter a valid email address.'); return; }
    setBusy(true);
    try {
      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result?.error) throw new Error(result.error.message || 'We could not sign you in.');
      await refreshSession();
      if (result?.data?.redirect) return;
      navigate(location.state?.from || '/account', { replace: true });
    } catch (err) { setError(err.message || 'Sign-in failed. Please try again.'); }
    finally { setBusy(false); }
  }

  return <AuthLayout eyebrow={t("auth.welcomeBack")} title={t("auth.goodToSee")} description={t("auth.signInDesc")} alternate={<>{t("auth.newTo")} <Link to="/sign-up">{t("auth.applyCreator")} <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice>
      <AuthNotice type="success">{verificationNotice}</AuthNotice>
      <label htmlFor="signin-email">{t("auth.email")}</label><input id="signin-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
      <div className="label-row"><label htmlFor="signin-password">{t("auth.password")}</label><Link to="/forgot-password">{t("auth.forgotPassword")}</Link></div>
      <div className="password-field"><input id="signin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder={t("auth.enterPassword")} required /><button type="button" className="password-toggle" aria-label={showPassword ? t('auth.hide') : t('auth.show')} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? t('auth.hide') : t('auth.show')}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? t('auth.signingIn') : t('auth.signIn')} <ArrowRight size={17} /></button>
    </form>
    <div className="secure-caption"><LockKeyhole size={14} /> {t("auth.secureNeon")}</div>
  </AuthLayout>;
}

function SignUpPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!authConfigured) return <AuthLayout eyebrow={t("auth.createEyebrow")} title={t("auth.applyTitle")} description={t("auth.createDescription")}><AuthNotice>Authentication is not configured yet. Add VITE_NEON_AUTH_URL to frontend/.env and restart the frontend.</AuthNotice></AuthLayout>;

  async function handleSubmit(event) {
    event.preventDefault(); setError(''); setSuccess('');
    if (!EMAIL_FORMAT_RE.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    if (password !== confirm) { setError(t('auth.passwordMismatch')); return; }
    setBusy(true);
    try {
      // Validate syntax, disposable-domain status and DNS mail routing before creating the Neon Auth account.
      const checkedEmail = await preflightEmail(email);
      const result = await authClient.signUp.email({
        name: name.trim(),
        email: checkedEmail.email,
        password,
        callbackURL: `${window.location.origin}/verify-email`,
      });
      if (result?.error) throw new Error(result.error.message || 'We could not create your account.');
      navigate(`/verify-email?email=${encodeURIComponent(checkedEmail.email)}`, { replace: true });
    } catch (err) { setError(err.message || 'Registration failed. Please try again.'); }
    finally { setBusy(false); }
  }

  return <AuthLayout eyebrow={t("auth.nextChapter")} title={t("auth.createCreatorTitle")} description={t("auth.createCreatorDesc")} alternate={<>{t("auth.alreadyHave")} <Link to="/sign-in">{t("auth.signIn")} <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice><AuthNotice type="success">{success}</AuthNotice>
      <label htmlFor="signup-name">{t("auth.yourName")}</label><input id="signup-name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder={t("auth.namePlaceholder")} maxLength={160} required />
      <label htmlFor="signup-email">{t("auth.email")}</label><input id="signup-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
      <label htmlFor="signup-password">{t("auth.createPassword")}</label><div className="password-field"><input id="signup-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder={t("auth.passwordMin")} minLength={8} required /><button type="button" className="password-toggle" aria-label={showPassword ? t('auth.hide') : t('auth.show')} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? t('auth.hide') : t('auth.show')}</button></div>
      <label htmlFor="signup-confirm">{t("auth.confirmPassword")}</label><div className="password-field"><input id="signup-confirm" type={showConfirm ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder={t("auth.enterAgain")} required /><button type="button" className="password-toggle" aria-label={showConfirm ? t('auth.hide') : t('auth.show')} aria-pressed={showConfirm} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? t('auth.hide') : t('auth.show')}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? t('auth.creatingAccount') : t('auth.createAccount')} <ArrowRight size={17} /></button>
      <p className="form-hint">{t("auth.passwordHint")}</p>
    </form>
    <div className="secure-caption"><ShieldCheck size={14} /> {t("auth.secureAccount")}</div>
  </AuthLayout>;
}

function ForgotPasswordPage() {
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSubmit(event) {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      const result = await authClient.requestPasswordReset({ email: email.trim(), redirectTo: `${window.location.origin}/reset-password` });
      if (result?.error) throw new Error(result.error.message || 'We could not send a reset email.');
      setSuccess(t('auth.resetSent'));
    } catch (err) { setError(err.message || 'We could not process that request.'); }
    finally { setBusy(false); }
  }

  return <AuthLayout eyebrow={t("auth.accountRecovery")} title={t("auth.getBackIn")} description={t("auth.recoveryDescription")} alternate={<>{t("auth.rememberPassword")} <Link to="/sign-in">{t("auth.backToSignIn")} <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}><AuthNotice>{error}</AuthNotice><AuthNotice type="success">{success}</AuthNotice><label htmlFor="reset-email">{t("auth.email")}</label><input id="reset-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required /><button className="button button-primary button-full" disabled={busy || !authConfigured}>{busy ? t('auth.sending') : t('auth.sendReset')} <ArrowRight size={17} /></button></form>
  </AuthLayout>;
}



function VerifyEmailPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const emailFromUrl = searchParams.get('email') || '';
  const [email, setEmail] = useState(emailFromUrl);
  const [otp, setOtp] = useState('');
  const [status, setStatus] = useState('ready');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function resendCode(event) {
    event?.preventDefault();
    setMessage('');
    setStatus('ready');
    if (!authConfigured || !authClient?.emailOtp?.sendVerificationOtp) {
      setStatus('error');
      setMessage(t('auth.authUnavailable'));
      return;
    }
    if (!email.trim()) {
      setStatus('error');
      setMessage(t('auth.enterEmail'));
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: 'email-verification',
      });
      if (result?.error) throw new Error(result.error.message || 'We could not send a verification code.');
      setResent(true);
      // Sending a code is not the same as verifying the email. Keep the form active.
      setStatus('ready');
      setMessage(t('auth.codeSent'));
    } catch (error) {
      setStatus('error');
      setMessage(error.message || 'We could not send a verification code. Please try again later.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setMessage('');
    if (!authClient?.emailOtp?.verifyEmail) {
      setStatus('error');
      setMessage('Email-code verification is not available in the current authentication configuration.');
      return;
    }
    if (!email.trim() || !/^\d{6}$/.test(otp.trim())) {
      setStatus('error');
      setMessage(t('auth.enterEmailCode'));
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: otp.trim() });
      if (result?.error) throw new Error(result.error.message || 'That verification code could not be accepted.');
      navigate('/sign-in', {
        replace: true,
        state: { verificationNotice: t('auth.emailVerified') },
      });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || t('auth.invalidCode'));
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout eyebrow={t("auth.emailVerification")} title={t("auth.verifyYourEmail")} description={t("auth.oneTimeCodeDesc")} alternate={<>{t('auth.alreadyVerified')} <Link to="/sign-in">{t('auth.continueSignIn')} <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={verifyCode}>
      <AuthNotice type={status === 'error' ? 'error' : 'success'}>{message}</AuthNotice>
      <label htmlFor="verification-email">{t('auth.email')}</label>
      <input id="verification-email" type="email" autoComplete="email" value={email} onChange={event => { setEmail(event.target.value); setStatus('ready'); setMessage(''); }} required />
      <label htmlFor="verification-code">{t('auth.verificationCode')}</label>
      <input id="verification-code" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={event => { setOtp(event.target.value.replace(/\D/g, '').slice(0, 6)); setStatus('ready'); setMessage(''); }} placeholder={t("auth.enterCode")} required />
      <button className="button button-primary button-full" type="submit" disabled={busy || status === 'verified'}>{busy ? t('auth.verifying') : t('auth.verifyEmail')} <ArrowRight size={17} /></button>
    </form>
    <button className="button button-secondary button-full" type="button" onClick={resendCode} disabled={busy || status === 'verified'}>{busy ? t('auth.pleaseWait') : t('auth.sendNewCode')}</button>
    {resent && <p className="form-hint">{t('auth.resendSafety')}</p>}
  </AuthLayout>;
}

function ResetPasswordPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!authConfigured || !authClient) { setError(t('auth.authUnavailable')); return; }
    if (!token) { setError(t('auth.resetTokenMissing')); return; }
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    if (password !== confirm) { setError('Your passwords do not match.'); return; }

    setBusy(true);
    try {
      await authClient.resetPassword({ newPassword: password, token });
      setSuccess(t('auth.passwordUpdated'));
    } catch (err) {
      setError(err.message || 'This reset link may have expired. Request a new one and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout eyebrow={t('auth.resetEyebrow')} title={t('auth.chooseNewPassword')} description={t('auth.strongPassword')} alternate={<>{t('auth.needReset')} <Link to="/forgot-password">{t('auth.requestNewReset')} <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice>
      <AuthNotice type="success">{success}</AuthNotice>
      <label htmlFor="new-password">{t('auth.newPassword')}</label>
      <div className="password-field"><input id="new-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)} required /><button type="button" className="password-toggle" aria-label={showPassword ? t('auth.hide') : t('auth.show')} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? t('auth.hide') : t('auth.show')}</button></div>
      <label htmlFor="confirm-new-password">{t('auth.confirmPassword')}</label>
      <div className="password-field"><input id="confirm-new-password" type={showConfirm ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={confirm} onChange={e => setConfirm(e.target.value)} required /><button type="button" className="password-toggle" aria-label={showConfirm ? t('auth.hide') : t('auth.show')} aria-pressed={showConfirm} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? t('auth.hide') : t('auth.show')}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy || !authConfigured || Boolean(success)}>{busy ? t('auth.updatingPassword') : t('auth.updatePassword')} <ArrowRight size={17} /></button>
      {success && <Link className="button button-secondary button-full" to="/sign-in">{t('auth.continueSignIn')}</Link>}
    </form>
  </AuthLayout>;
}

function CreatorOnboardingPage() {
  const { t } = useLanguage();
  const { session, isPending } = useContext(AuthContext);
  const navigate = useNavigate();
  const [publicName, setPublicName] = useState(session?.user?.name || '');
  const [countryCode, setCountryCode] = useState('');
  const [language, setLanguage] = useState('en');
  const [languageOptions, setLanguageOptions] = useState([]);
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
  const [biography, setBiography] = useState('');
  const [agreement, setAgreement] = useState(null);
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [agreementLoading, setAgreementLoading] = useState(true);
  const [agreementError, setAgreementError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showMonetizationNotice, setShowMonetizationNotice] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/api/catalogue/languages').then(result => { if (active) setLanguageOptions(result.languages || []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setAgreementLoading(true);
    setAgreementAccepted(false);
    apiRequest('/api/creators/agreement?language=' + encodeURIComponent(language))
      .then(result => { if (active) { setAgreement(result.agreement); setAgreementError(''); } })
      .catch(err => { if (active) { setAgreement(null); setAgreementError(err.message || 'The current creator agreement is unavailable.'); } })
      .finally(() => { if (active) setAgreementLoading(false); });
    return () => { active = false; };
  }, [language]);

  useEffect(() => {
    let active = true;
    apiRequest('/api/creators/dashboard')
      .then(result => {
        if (!active || result.creator?.status !== 'rejected') return;
        const creator = result.creator;
        setPublicName(creator.public_name || '');
        setCountryCode(creator.country_code || '');
        setLanguage(creator.preferred_language || 'en');
        setTimezone(creator.timezone || '');
        setBiography(creator.biography || '');
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (isPending) return <div className="loading-screen"><div className="loader"/><p>Checking your sign-in…</p></div>;
  if (!session?.user) return <Navigate to="/sign-in" replace />;
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      if (!agreement || !agreementAccepted) throw new Error('Read and accept the current creator agreement before applying.');
      await apiRequest('/api/creators/onboarding', { method: 'POST', body: JSON.stringify({ publicName, countryCode: countryCode || null, preferredLanguage: language, timezone: timezone || null, biography, agreementId: agreement.id }) });
      setShowMonetizationNotice(true);
    } catch (err) { setError(err.message || 'We could not submit your creator application.'); }
    finally { setBusy(false); }
  }
  return <>
  <AuthLayout eyebrow="CREATOR APPLICATION" title="Share what you know." description="Tell us about your creator profile. Your application will be reviewed before publishing and monetization are enabled." alternate={<>Already applied? <Link to="/creator/dashboard">Open Creator Studio <ArrowRight size={14}/></Link></>}>
    <form className="auth-form" onSubmit={submit}><AuthNotice>{error}</AuthNotice>
      <label htmlFor="creator-public-name">Public creator name</label><input id="creator-public-name" value={publicName} onChange={e => setPublicName(e.target.value)} minLength={2} maxLength={160} required placeholder="Name shown to learners"/>
      <label htmlFor="creator-country">Country code (optional)</label><input id="creator-country" value={countryCode} onChange={e => setCountryCode(e.target.value.toUpperCase())} maxLength={2} placeholder="e.g. KE, GB, US"/>
      <label htmlFor="creator-language">{t('creator.preferredLanguage')}</label><select id="creator-language" value={language} onChange={e => setLanguage(e.target.value)} required>{languageOptions.map(option => <option key={option.locale_code} value={option.locale_code}>{option.native_name} · {option.language_name}</option>)}</select><p className="field-hint">{t('creator.preferredLanguageHint')}</p>
      <label htmlFor="creator-timezone">Time zone</label><input id="creator-timezone" value={timezone} onChange={e => setTimezone(e.target.value)} maxLength={80} placeholder="e.g. Africa/Nairobi"/>
      <label htmlFor="creator-bio">Short biography (optional)</label><textarea id="creator-bio" value={biography} onChange={e => setBiography(e.target.value)} maxLength={5000} rows={4} placeholder="Describe your experience and the knowledge you want to share."/>
      <section className="creator-agreement-panel" aria-labelledby="creator-agreement-heading">
        <h3 id="creator-agreement-heading">Creator agreement</h3>
        {agreementLoading ? <p role="status">Loading current agreement…</p> : agreement ? <>
          <p><strong>{agreement.title}</strong> · Version {agreement.version}</p>
          <pre>{agreement.content}</pre>
          <label className="checkbox-label"><input type="checkbox" checked={agreementAccepted} onChange={event => setAgreementAccepted(event.target.checked)}/> I have read and agree to this creator agreement.</label>
        </> : <AuthNotice>{agreementError || 'No current creator agreement is published. Applications are temporarily unavailable.'}</AuthNotice>}
      </section>
      <button className="button button-primary button-full" type="submit" disabled={busy || agreementLoading || !agreement || !agreementAccepted}>{busy ? 'Submitting application…' : 'Submit creator application'} <ArrowRight size={17}/></button>
    </form>
  </AuthLayout>
  {showMonetizationNotice && (
    <div className="creator-monetization-overlay">
      <section className="creator-monetization-dialog" role="dialog" aria-modal="true" aria-labelledby="creator-monetization-title" aria-describedby="creator-monetization-description">
        <div className="creator-monetization-icon"><CheckCircle2 size={28} aria-hidden="true" /></div>
        <span className="workspace-kicker">CREATOR UPDATE</span>
        <h2 id="creator-monetization-title">{t('creator.monetizationNoticeTitle')}</h2>
        <p id="creator-monetization-description">{t('creator.monetizationNoticeBody')}</p>
        <button className="button button-primary button-full" type="button" autoFocus onClick={() => navigate('/creator/dashboard', { replace: true })}>
          {t('creator.monetizationNoticeCta')} <ArrowRight size={17} />
        </button>
      </section>
    </div>
  )}
  </>;
}

function AccountPage() {
  const { t } = useLanguage();
  const { session, isPending, refreshSession } = useContext(AuthContext);
  const [profile, setProfile] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [errorDetails, setErrorDetails] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (isPending) return;
      if (!session?.user) { if (active) setStatus('signed-out'); return; }
      try {
        const result = await apiRequest('/api/auth/me');
        if (active) { setProfile(result.user); setStatus('ready'); }
      } catch (err) {
        if (active) {
          setError(err.message || 'The account request failed.');
          setErrorDetails({
            status: err.status ?? 'Request did not receive an HTTP response',
            requestUrl: err.requestUrl || null,
            responseUrl: err.responseUrl || null,
            contentType: err.contentType || null,
            responsePreview: err.responsePreview || null,
          });
          setStatus('error');
        }
      }
    }
    load();
    return () => { active = false; };
  }, [isPending, session?.user?.id]);

  if (!authConfigured) return <Navigate to="/sign-in" replace />;
  if (isPending || status === 'loading') return <div className="loading-screen"><div className="loader"></div><p>Preparing your account…</p></div>;
  if (!session?.user) return <Navigate to="/sign-in" replace />;
  const authUser = session.user;
  if (status === 'ready') {
    const roles = profile?.roles || [];
    if (['super_admin','platform_admin','content_moderator','customer_support','finance_admin','analytics_viewer'].some(role => roles.includes(role))) return <Navigate to="/admin" replace />;
    if (roles.includes('creator')) return <Navigate to="/creator/dashboard" replace />;
    return <Navigate to="/creator/onboarding" replace />;
  }

  async function signOut() {
    await authClient.signOut();
    await refreshSession();
    window.location.assign('/');
  }

  return <div className="account-page"><header className="account-header"><Brand /><LanguageSwitcher/><Link className="notification-account-link" to="/notifications">{t("nav.notifications")}</Link><button className="button button-secondary signout-button" onClick={signOut}><LogOut size={16} /> {t('account.signOut')}</button></header><main id="main-content" tabIndex="-1" className="account-content"><div className="eyebrow">{t('account.yourAccount')}</div><h1>{t('account.welcome')}{profile?.displayName || authUser.name ? `, ${profile?.displayName || authUser.name}` : ''}.</h1><p className="account-lead">{t('account.lead')}</p>{status === 'error' ? <><AuthNotice>{error} The backend account connection needs attention before we can load your account profile.</AuthNotice>{errorDetails && <section className="account-card" aria-label="Connection diagnostics"><div><h2>{t('account.diagnostics')}</h2><div className="account-meta"><span>{t('account.httpStatus')} {errorDetails.status}</span>{errorDetails.requestUrl && <span>{t('account.requested')} {errorDetails.requestUrl}</span>}{errorDetails.responseUrl && <span>{t('account.responseUrl')} {errorDetails.responseUrl}</span>}{errorDetails.contentType && <span>{t('account.responseType')} {errorDetails.contentType}</span>}{errorDetails.responsePreview && <span>{t('account.responsePreview')} {errorDetails.responsePreview}</span>}</div></div></section>}</> : status === 'ready' ? <section className="account-card"><div className="account-card-icon"><CheckCircle2 size={23} /></div><div><h2>{t('account.connected')}</h2><p>{profile?.email || authUser.email}</p><div className="account-meta"><span>{t('account.status')} {profile?.accountStatus || t('account.active')}</span><span>{t('account.roles')} {(profile?.roles || []).join(', ') || t('account.notAssigned')}</span></div></div></section> : null}<section className="empty-library"><div className="empty-library-icon"><Library size={25} /></div><h2>{t('account.learningLibrary')}</h2><p>{t('account.libraryDesc')}</p><span className="coming-soon">{t('account.libraryStatus')}</span></section></main></div>;
}

function NotFound() {
  return <main id="main-content" tabIndex="-1" className="not-found"><Brand /><span className="eyebrow">404 · PAGE NOT FOUND</span><h1>This page isn't here.</h1><p>The page may have moved, or the address may be incorrect.</p><Link className="button button-primary" to="/">Return home <ArrowRight size={16} /></Link></main>;
}

function AppRoutes() {
  const { session } = useContext(AuthContext);
  return <LanguageProvider session={session}><a className="skip-link" href="#main-content">Skip to main content</a><Routes>
    <Route path="/" element={<HomePage />} />
    <Route path="/catalogue" element={<StorefrontPage />} />
    <Route path="/products/:slug" element={<StorefrontPage />} />
<Route path="/creators/:creatorId" element={<CreatorProfilePage />} />
    <Route path="/legal/:documentType" element={<LegalDocumentPage />} />
    <Route path="/privacy-controls" element={<PrivacyControlsPage />} />
    <Route path="/support" element={<SupportPage />} />
    <Route path="/support/:reference" element={<SupportPage />} />
<Route path="/checkout" element={<CheckoutPage />} />
    <Route path="/payment/status" element={<PaymentStatusPage />} />
    <Route path="/access" element={<CustomerAccessPage />} />
    <Route path="/access/recover" element={<CustomerAccessRecoveryPage />} />
    <Route path="/library" element={<CustomerLibraryPage />} />
    <Route path="/library/:purchaseId" element={<CustomerReaderPage />} />
    <Route path="/sign-in" element={<SignInPage />} />
    <Route path="/sign-up" element={<SignUpPage />} />
    <Route path="/verify-email" element={<VerifyEmailPage />} />
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/account" element={<AccountPage />} />
    <Route path="/notifications" element={<NotificationCenterPage />} />
    <Route path="/creator/onboarding" element={<CreatorOnboardingPage />} />
    <Route path="/creator/dashboard" element={<CreatorDashboard />} />
    <Route path="/creator/tutorials" element={<CreatorTutorials />} />
    <Route path="/admin" element={<AdminDashboard />} />
    <Route path="/admin/legal-documents" element={<AdminLegalDocumentsPage />} />
    <Route path="/admin/settings" element={<AdminSettingsPage />} />
    <Route path="/admin/support" element={<AdminSupportPage />} />
    <Route path="/admin/orders" element={<AdminOrderOperationsPage />} />
    <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />
    <Route path="/requests" element={<ProductRequestsPage />} />
    <Route path="/admin/product-requests" element={<AdminProductRequestsPage />} />
    <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
    <Route path="/admin/jobs" element={<AdminJobsPage />} />
    <Route path="/admin/users" element={<AdminUsersPage />} />
     <Route path="/admin/privacy" element={<AdminPrivacyRequestsPage />} />
    <Route path="*" element={<NotFound />} />
  </Routes><CookieConsentManager /></LanguageProvider>;
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>;
}