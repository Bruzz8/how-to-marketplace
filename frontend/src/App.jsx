import { createContext, useContext, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, BookOpen, CheckCircle2, ChevronRight, CircleHelp,
  GraduationCap, Library, LockKeyhole, LogOut, Menu, ShieldCheck,
  Sparkles, X
} from 'lucide-react';
import { apiRequest, preflightEmail, publicApiRequest } from './lib/api';
import AdminSettingsPage from './pages/AdminSettingsPage';
import { authClient, authConfigured } from './lib/auth';
import AdminDashboard from './pages/AdminDashboard';
import CreatorDashboard from './pages/CreatorDashboard';
import CreatorTutorials from './pages/CreatorTutorials';
import StudioPage from './pages/StudioPage';
import StorefrontPage from './pages/StorefrontPage';
import CheckoutReturnPage from './pages/CheckoutReturnPage';
import BuyerAccessPage from './pages/BuyerAccessPage';
import PurchaseRecoveryPage from './pages/PurchaseRecoveryPage';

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

const socialChannels = [
  { label: 'Telegram', key: 'social_telegram_url', hosts: ['t.me', 'telegram.me'] },
  { label: 'WhatsApp', key: 'social_whatsapp_url', hosts: ['wa.me', 'whatsapp.com', 'www.whatsapp.com', 'api.whatsapp.com'] },
  { label: 'Instagram', key: 'social_instagram_url', hosts: ['instagram.com', 'www.instagram.com'] },
  { label: 'Facebook', key: 'social_facebook_url', hosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.me'] },
  { label: 'TikTok', key: 'social_tiktok_url', hosts: ['tiktok.com', 'www.tiktok.com'] },
  { label: 'YouTube', key: 'social_youtube_url', hosts: ['youtube.com', 'www.youtube.com', 'youtu.be', 'm.youtube.com'] },
];

function SocialIcon({ label }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" focusable="false" {...common}>
      {label === 'Telegram' && <path d="M21 3 3.8 10.1c-.9.4-.8 1.7.2 2l4.4 1.4 1.5 4.7c.3.9 1.4 1.1 2 .4L21 3Zm-12.6 10.5L17 7.2l-7.1 7.1m0 0 .2 4.1 3-3" />}
      {label === 'WhatsApp' && <><path d="M20.2 11.7a8.2 8.2 0 0 1-12.1 7.2L3 20l1.2-4.8a8.2 8.2 0 1 1 16-3.5Z"/><path d="M8.4 8.1c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.8 1.8c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4-.1.6.6 1 1.4 1.8 2.4 2.3.2.1.4.1.6-.1l.8-.9c.2-.2.4-.2.6-.1l1.7.8c.3.1.4.3.4.5 0 .4-.2 1.2-.7 1.6-.5.5-1.2.7-2 .6-1-.1-2.2-.6-3.5-1.7-1.6-1.3-2.7-3-3-4.1-.3-1 .1-2 .9-2.5Z"/></>}
      {label === 'Instagram' && <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.8" r=".8" fill="currentColor" stroke="none"/></>}
      {label === 'Facebook' && <path d="M14 21v-8h2.8l.4-3H14V8.1c0-.9.3-1.5 1.6-1.5h1.7V4a22 22 0 0 0-2.5-.1c-2.5 0-4.2 1.5-4.2 4.3V10H8v3h2.6v8"/>}
      {label === 'TikTok' && <path d="M14 3v11.2a4 4 0 1 1-3-3.9M14 3c.5 2.8 2.2 4.5 5 5"/>}
      {label === 'YouTube' && <><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none"/></>}
    </svg>
  );
}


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
      <img className="brand-logo" src={light ? '/logo-light.svg' : '/logo.svg'} alt="HOW TO? — Learn, Create, Earn" />
    </Link>
  );
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { session } = useContext(AuthContext);
  const signedIn = Boolean(session?.user);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <button className="mobile-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`main-nav ${menuOpen ? 'nav-open' : ''}`} aria-label="Main navigation">
          <Link to="/catalogue" onClick={() => setMenuOpen(false)}>Discover</Link>
          <a href="/#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
          <a href="/#creators" onClick={() => setMenuOpen(false)}>For creators</a>
          {signedIn ? (
            <Link className="nav-primary" to="/account" onClick={() => setMenuOpen(false)}>My account <ArrowRight size={16} /></Link>
          ) : (
            <>
              <Link className="nav-login" to="/sign-in" onClick={() => setMenuOpen(false)}>Sign in</Link>
              <Link className="nav-primary" to="/sign-up" onClick={() => setMenuOpen(false)}>Creator sign up <ArrowRight size={16} /></Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const [socialSettings, setSocialSettings] = useState({});
  useEffect(() => {
    let active = true;
    publicApiRequest('/api/platform/config')
      .then(result => { if (active) setSocialSettings(result.social || {}); })
      .catch(() => { if (active) setSocialSettings({}); });
    return () => { active = false; };
  }, []);

  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div><Brand light /><p>Practical knowledge. Clear guidance.<br />Skills that move you forward.</p></div>
        <div className="footer-links"><span>Explore</span><a href="/#discover">Discover learning</a><Link to="/sign-up">Apply as a creator</Link><Link to="/sign-in">Sign in</Link></div>
        <div className="footer-links footer-contact"><span>Talk to our team</span>{validSupportEmail && <a href={`mailto:${validSupportEmail}`}>Email support</a>}<div className="footer-socials" aria-label="Our social media channels">{socialChannels.map(channel => {
          const url = trustedSocialUrl(socialSettings[channel.key], channel.hosts);
          return url
            ? <a className="footer-social-link" key={channel.label} href={url} target="_blank" rel="noopener noreferrer" aria-label={channel.label} title={channel.label}><SocialIcon label={channel.label}/><span>{channel.label}</span></a>
            : <span className="footer-social-link footer-social-link-disabled" key={channel.label} aria-label={`${channel.label} link not configured`} title={`${channel.label} link not configured`}><SocialIcon label={channel.label}/><span>{channel.label}</span></span>;
        })}</div><a href="/#how-it-works">How it works</a></div>
      </div>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} YB TECH COMPANY. All rights reserved.</span><span>Built for curious minds, everywhere.</span></div>
    </footer>
  );
}

function HomePage() {
  return (
    <>
      <Header />
      <main>
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><Sparkles size={14} /> KNOWLEDGE THAT MOVES YOU</div>
            <h1>Learn something<br /><span>that changes</span> everything.</h1>
            <p className="hero-description">Practical tutorials and expert-led guides that help you build real skills, solve problems and take your next step with confidence.</p>
            <div className="hero-actions"><Link className="button button-primary" to="/sign-up">Become a creator <ArrowRight size={17} /></Link><a className="button button-secondary" href="#how-it-works">See how it works</a><Link className="button button-secondary" to="/catalogue">Access products <ArrowRight size={17} /></Link></div>
            <div className="hero-proof"><span><CheckCircle2 size={16} /> Learn at your own pace</span><span><ShieldCheck size={16} /> Secure access to your purchases</span></div>
          </div>
          <div className="hero-visual" aria-label="Learning journey illustration">
            <div className="visual-orbit orbit-one"></div><div className="visual-orbit orbit-two"></div>
            <div className="visual-core"><div className="core-icon"><BookOpen size={43} strokeWidth={1.5} /></div><span>KNOWLEDGE, UNLOCKED</span><strong>Your next skill<br />starts here.</strong></div>
            <div className="floating-card card-top"><span className="float-icon"><GraduationCap size={19} /></span><div><strong>Learn with purpose</strong><small>Step-by-step guidance</small></div></div>
            <div className="floating-card card-bottom"><span className="float-icon float-icon-blue"><Library size={19} /></span><div><strong>Your learning library</strong><small>Access what you own</small></div></div>
            <div className="visual-dot dot-one"></div><div className="visual-dot dot-two"></div>
          </div>
        </section>

        <section className="value-strip" id="discover">
          <div><span className="value-number">01</span><div><strong>Practical by design</strong><small>Learn skills you can put to work.</small></div></div>
          <div><span className="value-number">02</span><div><strong>Clear and structured</strong><small>Follow focused, step-by-step lessons.</small></div></div>
          <div><span className="value-number">03</span><div><strong>Yours to revisit</strong><small>Lifetime access to versions you purchase.</small></div></div>
        </section>

        <section className="section-how" id="how-it-works">
          <div className="section-heading"><div className="eyebrow">A BETTER WAY TO LEARN</div><h2>Knowledge should take you<br /><span>somewhere.</span></h2><p>From the first question to a new capability, every step should feel clear.</p></div>
          <div className="steps-grid">
            <article className="step-card"><span className="step-index">01</span><div className="step-icon"><CircleHelp size={23} /></div><h3>Find your next answer</h3><p>Explore practical learning resources built around real questions, useful skills and meaningful outcomes.</p></article>
            <article className="step-card"><span className="step-index">02</span><div className="step-icon"><LockKeyhole size={23} /></div><h3>Get secure access</h3><p>Choose the resource and version that fits your needs. Your purchase is securely recorded.</p></article>
            <article className="step-card"><span className="step-index">03</span><div className="step-icon"><GraduationCap size={23} /></div><h3>Learn at your pace</h3><p>Return to the version you purchased and continue learning whenever you are ready.</p></article>
          </div>
        </section>

        <section className="creator-band" id="creators"><div><div className="eyebrow eyebrow-light">SHARE WHAT YOU KNOW</div><h2>Good knowledge<br />deserves a wider reach.</h2><p>Have practical expertise worth sharing? Apply to become a HOW TO? creator. Approved creators can publish practical learning resources and earn from their work.</p></div><div className="creator-side"><span className="creator-symbol"><GraduationCap size={35} /></span><strong>For educators, specialists<br />and independent creators.</strong><span className="coming-soon">CREATOR APPLICATIONS · REVIEW REQUIRED</span></div></section>
      </main>
      <Footer />
    </>
  );
}

function AuthLayout({ eyebrow, title, description, children, alternate }) {
  return (
    <main className="auth-shell">
      <div className="auth-aside"><Brand light /><div className="auth-aside-content"><div className="eyebrow eyebrow-light">MAKE ROOM TO GROW</div><h1>Every skill<br />starts with<br /><span>a question.</span></h1><p>Find the guidance to turn curiosity into capability.</p><div className="auth-aside-note"><ShieldCheck size={18} /> Secure sign-in powered by Neon Auth</div></div><span className="aside-foot">HOW TO? · YB TECH COMPANY</span></div>
      <section className="auth-main"><div className="auth-form-wrap"><Link to="/" className="back-link"><ChevronRight size={15} className="back-chevron" /> Back to home</Link><div className="auth-heading"><div className="eyebrow">{eyebrow}</div><h2>{title}</h2><p>{description}</p></div>{children}<div className="auth-alternate">{alternate}</div><p className="auth-legal">By continuing, you agree to use HOW TO? responsibly and in accordance with our terms and privacy practices.</p></div></section>
    </main>
  );
}

function AuthNotice({ type = 'error', children }) {
  if (!children) return null;
  return <div className={`form-notice notice-${type}`} role={type === 'error' ? 'alert' : 'status'}>{type === 'success' && <CheckCircle2 size={17} />}{children}</div>;
}

function GoogleSignInButton({ setError, setBusy }) {
  async function signInWithGoogle() {
    setError('');
    setBusy(true);
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: `${window.location.origin}/account`,
      });
      if (result?.error) throw new Error(result.error.message || 'Google sign-in could not be started.');
    } catch (error) {
      setError(error.message || 'Google sign-in could not be started. Please try again.');
      setBusy(false);
    }
  }
  return <button className="button button-secondary button-full google-signin-button" type="button" onClick={signInWithGoogle}>
    <svg className="google-logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.6-4.1 6v5h6.6c3.9-3.6 6.1-8.8 6.1-14.7z"/>
      <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2C9.2 39.5 16 44 24 44z"/>
      <path fill="#FBBC05" d="M12.6 27.8c-.4-1.2-.7-2.5-.7-3.8s.2-2.6.7-3.8V15H5.8C4.4 17.8 3.6 20.8 3.6 24s.8 6.2 2.2 9l6.8-5.2z"/>
      <path fill="#EA4335" d="M24 11.8c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.8 29.5 4 24 4 16 4 9.2 8.5 5.8 15l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4z"/>
    </svg> Continue with Google
  </button>;
}

function NotificationScrollManager() {
  useEffect(() => {
    const handled = new WeakMap();
    const scrollToNotice = node => {
      if (!(node instanceof Element)) return;
      const notice = node.matches('[role="alert"], [role="status"]')
        ? node
        : node.closest('[role="alert"], [role="status"]');
      if (!notice) return;
      const message = notice.textContent.trim();
      if (!message || handled.get(notice) === message) return;
      if (notice.getAttribute('role') === 'status' && /^(loading|opening|checking|preparing|prices are compared)/i.test(message)) return;
      handled.set(notice, message);
      window.requestAnimationFrame(() => notice.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'childList') record.addedNodes.forEach(scrollToNotice);
        else if (record.type === 'characterData') scrollToNotice(record.target.parentElement);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    document.querySelectorAll('[role="alert"], [role="status"]').forEach(scrollToNotice);
    return () => observer.disconnect();
  }, []);
  return null;
}

function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshSession } = useContext(AuthContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const verificationNotice = location.state?.verificationNotice || '';

  if (!authConfigured) return <AuthLayout eyebrow="ACCOUNT ACCESS" title="Sign in" description="Access your HOW TO? account."><AuthNotice>Authentication is not configured yet. Add VITE_NEON_AUTH_URL to frontend/.env and restart the frontend.</AuthNotice></AuthLayout>;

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

  return <AuthLayout eyebrow="WELCOME BACK" title="Good to see you." description="Sign in to continue your learning journey." alternate={<>New to HOW TO? <Link to="/sign-up">Apply as a creator <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice>
      <AuthNotice type="success">{verificationNotice}</AuthNotice>
      <label htmlFor="signin-email">Email address</label><input id="signin-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
      <div className="label-row"><label htmlFor="signin-password">Password</label><Link to="/forgot-password">Forgot password?</Link></div>
      <div className="password-field"><input id="signin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required /><button type="button" className="password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? 'Signing you in…' : 'Sign in'} <ArrowRight size={17} /></button>
    </form>
    <GoogleSignInButton setError={setError} setBusy={setBusy} />
    <div className="secure-caption"><LockKeyhole size={14} /> Your credentials are handled securely by Neon Auth.</div>
  </AuthLayout>;
}

function SignUpPage() {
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

  if (!authConfigured) return <AuthLayout eyebrow="CREATE YOUR ACCOUNT" title="Apply as a creator." description="Create your creator sign-in and apply to publish practical learning resources."><AuthNotice>Authentication is not configured yet. Add VITE_NEON_AUTH_URL to frontend/.env and restart the frontend.</AuthNotice></AuthLayout>;

  async function handleSubmit(event) {
    event.preventDefault(); setError(''); setSuccess('');
    if (!EMAIL_FORMAT_RE.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    if (password !== confirm) { setError('Your passwords do not match.'); return; }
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

  return <AuthLayout eyebrow="YOUR NEXT CHAPTER" title="Create your creator account." description="Set up secure creator access, verify your email and submit your application." alternate={<>Already have a creator account? <Link to="/sign-in">Sign in <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice><AuthNotice type="success">{success}</AuthNotice>
      <label htmlFor="signup-name">Work / business name</label><input id="signup-name" autoComplete="organization" value={name} onChange={e => setName(e.target.value)} placeholder="The name customers should see on your products" maxLength={160} required /><p className="form-hint">This becomes your public publisher name and will appear automatically on every product you publish.</p>
      <label htmlFor="signup-email">Email address</label><input id="signup-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
      <label htmlFor="signup-password">Create password</label><div className="password-field"><input id="signup-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required /><button type="button" className="password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div>
      <label htmlFor="signup-confirm">Confirm password</label><div className="password-field"><input id="signup-confirm" type={showConfirm ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Enter your password again" required /><button type="button" className="password-toggle" aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={showConfirm} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? 'Hide' : 'Show'}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? 'Creating your account…' : 'Create account'} <ArrowRight size={17} /></button>
      <p className="form-hint">Use at least 8 characters. Never reuse a password from another service.</p>
    </form>
    <GoogleSignInButton setError={setError} setBusy={setBusy} />
    <div className="secure-caption"><ShieldCheck size={14} /> Your account is protected by Neon Auth.</div>
  </AuthLayout>;
}

function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSubmit(event) {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      const result = await authClient.requestPasswordReset({ email: email.trim(), redirectTo: `${window.location.origin}/reset-password` });
      if (result?.error) throw new Error(result.error.message || 'We could not send a reset email.');
      setSuccess('If an account exists for this email, password reset instructions will be sent.');
    } catch (err) { setError(err.message || 'We could not process that request.'); }
    finally { setBusy(false); }
  }

  return <AuthLayout eyebrow="ACCOUNT RECOVERY" title="Let's get you back in." description="Enter the email address associated with your account." alternate={<>Remembered your password? <Link to="/sign-in">Back to sign in <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}><AuthNotice>{error}</AuthNotice><AuthNotice type="success">{success}</AuthNotice><label htmlFor="reset-email">Email address</label><input id="reset-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required /><button className="button button-primary button-full" disabled={busy || !authConfigured}>{busy ? 'Sending…' : 'Send reset instructions'} <ArrowRight size={17} /></button></form>
  </AuthLayout>;
}



function VerifyEmailPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const emailFromUrl = searchParams.get('email') || '';
  const [email, setEmail] = useState(emailFromUrl);
  const [otp, setOtp] = useState('');
  const [status, setStatus] = useState('ready');
  const [message, setMessage] = useState('Enter the verification code sent to your email address.');
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function resendCode(event) {
    event?.preventDefault();
    setMessage('');
    setStatus('ready');
    if (!authConfigured || !authClient?.emailOtp?.sendVerificationOtp) {
      setStatus('error');
      setMessage('Email-code verification is not available in the current authentication configuration.');
      return;
    }
    if (!email.trim()) {
      setStatus('error');
      setMessage('Enter the email address you used to register.');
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
      setMessage('If this account can receive a verification code, Neon Auth has sent one. Check your inbox and spam folder.');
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
      setMessage('Enter your email address and the verification code from the email.');
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: otp.trim() });
      if (result?.error) throw new Error(result.error.message || 'That verification code could not be accepted.');
      navigate('/sign-in', {
        replace: true,
        state: { verificationNotice: 'Your email address has been verified successfully. You can now sign in to HOW TO?.' },
      });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || 'That code is invalid or expired. Request a new code and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout eyebrow="EMAIL VERIFICATION" title="Verify your email." description="Enter the one-time verification code sent by Neon Auth. Codes expire, so use the latest email you received." alternate={<>Already verified? <Link to="/sign-in">Continue to sign in <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={verifyCode}>
      <AuthNotice type={status === 'error' ? 'error' : 'success'}>{message}</AuthNotice>
      <label htmlFor="verification-email">Email address</label>
      <input id="verification-email" type="email" autoComplete="email" value={email} onChange={event => { setEmail(event.target.value); setStatus('ready'); setMessage(''); }} required />
      <label htmlFor="verification-code">Verification code</label>
      <input id="verification-code" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={event => { setOtp(event.target.value.replace(/\D/g, '').slice(0, 6)); setStatus('ready'); setMessage(''); }} placeholder="Enter the code from your email" required />
      <button className="button button-primary button-full" type="submit" disabled={busy || status === 'verified'}>{busy ? 'Verifying…' : 'Verify email'} <ArrowRight size={17} /></button>
    </form>
    <button className="button button-secondary button-full" type="button" onClick={resendCode} disabled={busy || status === 'verified'}>{busy ? 'Please wait…' : 'Send a new verification code'}</button>
    {resent && <p className="form-hint">For your security, request a new code only when needed. Older codes may stop working.</p>}
  </AuthLayout>;
}

function ResetPasswordPage() {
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
    if (!authConfigured || !authClient) { setError('Authentication is not configured. Please try again later.'); return; }
    if (!token) { setError('This password reset link is missing its token. Request a new reset email.'); return; }
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    if (password !== confirm) { setError('Your passwords do not match.'); return; }

    setBusy(true);
    try {
      await authClient.resetPassword({ newPassword: password, token });
      setSuccess('Your password has been updated. You can now sign in with your new password.');
    } catch (err) {
      setError(err.message || 'This reset link may have expired. Request a new one and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout eyebrow="SECURE ACCOUNT RECOVERY" title="Choose a new password." description="Create a strong password you have not used on another service." alternate={<>Need another reset link? <Link to="/forgot-password">Request a new one <ArrowRight size={14} /></Link></>}>
    <form className="auth-form" onSubmit={handleSubmit}>
      <AuthNotice>{error}</AuthNotice>
      <AuthNotice type="success">{success}</AuthNotice>
      <label htmlFor="new-password">New password</label>
      <div className="password-field"><input id="new-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)} required /><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide new password' : 'Show new password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div>
      <label htmlFor="confirm-new-password">Confirm new password</label>
      <div className="password-field"><input id="confirm-new-password" type={showConfirm ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={confirm} onChange={e => setConfirm(e.target.value)} required /><button type="button" className="password-toggle" aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={showConfirm} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? 'Hide' : 'Show'}</button></div>
      <button className="button button-primary button-full" type="submit" disabled={busy || !authConfigured || Boolean(success)}>{busy ? 'Updating password…' : 'Update password'} <ArrowRight size={17} /></button>
      {success && <Link className="button button-secondary button-full" to="/sign-in">Continue to sign in</Link>}
    </form>
  </AuthLayout>;
}

function CreatorOnboardingPage() {
  const { session, isPending } = useContext(AuthContext);
  const navigate = useNavigate();
  const [publicName, setPublicName] = useState(session?.user?.name || '');
  const [countryCode, setCountryCode] = useState('');
  const [language, setLanguage] = useState('en');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
  const [biography, setBiography] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (isPending) return <div className="loading-screen"><div className="loader"/><p>Checking your sign-in…</p></div>;
  if (!session?.user) return <Navigate to="/sign-in" replace />;
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      await apiRequest('/api/creators/onboarding', { method: 'POST', body: JSON.stringify({ publicName, countryCode: countryCode || null, preferredLanguage: language, timezone: timezone || null, biography }) });
      navigate('/creator/dashboard', { replace: true, state: { showMonetizationNotice: true } });
    } catch (err) { setError(err.message || 'We could not submit your creator application.'); }
    finally { setBusy(false); }
  }
  return <AuthLayout eyebrow="CREATOR APPLICATION" title="Share what you know." description="Tell us about your creator profile. Your application will be reviewed before publishing and monetization are enabled." alternate={<>Already applied? <Link to="/creator/dashboard">Open Creator Studio <ArrowRight size={14}/></Link></>}>
    <form className="auth-form" onSubmit={submit}><AuthNotice>{error}</AuthNotice>
      <label htmlFor="creator-public-name">Work / business name shown to customers</label><input id="creator-public-name" value={publicName} onChange={e => setPublicName(e.target.value)} minLength={2} maxLength={160} required placeholder="Your professional or company name"/><p className="form-hint">Saved once in your creator profile. HOW TO? will automatically display this name on all your products.</p>
      <label htmlFor="creator-country">Country code (optional)</label><input id="creator-country" value={countryCode} onChange={e => setCountryCode(e.target.value.toUpperCase())} maxLength={2} placeholder="e.g. KE, GB, US"/>
      <label htmlFor="creator-language">Preferred language</label><input id="creator-language" value={language} onChange={e => setLanguage(e.target.value)} maxLength={12} required placeholder="en"/>
      <label htmlFor="creator-timezone">Time zone</label><input id="creator-timezone" value={timezone} onChange={e => setTimezone(e.target.value)} maxLength={80} placeholder="e.g. Africa/Nairobi"/>
      <label htmlFor="creator-bio">Short biography (optional)</label><textarea id="creator-bio" value={biography} onChange={e => setBiography(e.target.value)} maxLength={5000} rows={4} placeholder="Describe your experience and the knowledge you want to share."/>
      <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? 'Submitting application…' : 'Submit creator application'} <ArrowRight size={17}/></button>
    </form>
  </AuthLayout>;
}

function AccountPage() {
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

  return <div className="account-page"><header className="account-header"><Brand /><button className="button button-secondary signout-button" onClick={signOut}><LogOut size={16} /> Sign out</button></header><main className="account-content"><div className="eyebrow">YOUR HOW TO? ACCOUNT</div><h1>Welcome{profile?.displayName || authUser.name ? `, ${profile?.displayName || authUser.name}` : ''}.</h1><p className="account-lead">Your learning journey starts here.</p>{status === 'error' ? <><AuthNotice>{error} The backend account connection needs attention before we can load your account profile.</AuthNotice>{errorDetails && <section className="account-card" aria-label="Connection diagnostics"><div><h2>Connection diagnostics</h2><div className="account-meta"><span>HTTP status: {errorDetails.status}</span>{errorDetails.requestUrl && <span>Requested: {errorDetails.requestUrl}</span>}{errorDetails.responseUrl && <span>Response URL: {errorDetails.responseUrl}</span>}{errorDetails.contentType && <span>Response type: {errorDetails.contentType}</span>}{errorDetails.responsePreview && <span>Response preview: {errorDetails.responsePreview}</span>}</div></div></section>}</> : status === 'ready' ? <section className="account-card"><div className="account-card-icon"><CheckCircle2 size={23} /></div><div><h2>Account connected</h2><p>{profile?.email || authUser.email}</p><div className="account-meta"><span>Account status: {profile?.accountStatus || 'Active'}</span><span>Access roles: {(profile?.roles || []).join(', ') || 'Not assigned'}</span></div></div></section> : null}<section className="empty-library"><div className="empty-library-icon"><Library size={25} /></div><h2>Your learning library is being prepared.</h2><p>Once the catalogue and purchase services are connected, your purchased tutorials and exact purchased versions will appear here.</p><span className="coming-soon">LEARNING LIBRARY · IN DEVELOPMENT</span></section></main></div>;
}

function NotFound() {
  return <div className="not-found"><Brand /><span className="eyebrow">404 · PAGE NOT FOUND</span><h1>This page isn't here.</h1><p>The page may have moved, or the address may be incorrect.</p><Link className="button button-primary" to="/">Return home <ArrowRight size={16} /></Link></div>;
}

export default function App() {
  return <AuthProvider><NotificationScrollManager /><Routes>
    <Route path="/" element={<HomePage />} />
    <Route path="/catalogue" element={<StorefrontPage />} />
    <Route path="/checkout/return" element={<CheckoutReturnPage />} />
    <Route path="/purchase-access" element={<BuyerAccessPage />} />
    <Route path="/purchase-recovery" element={<PurchaseRecoveryPage />} />
    <Route path="/products/:slug" element={<StorefrontPage />} />
    <Route path="/products/:slug/lessons" element={<StorefrontPage />} />
    <Route path="/sign-in" element={<SignInPage />} />
    <Route path="/sign-up" element={<SignUpPage />} />
    <Route path="/verify-email" element={<VerifyEmailPage />} />
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/account" element={<AccountPage />} />
    <Route path="/creator/onboarding" element={<CreatorOnboardingPage />} />
    <Route path="/creator/dashboard" element={<CreatorDashboard />} />
    <Route path="/creator/tutorials" element={<CreatorTutorials />} />
    <Route path="/studio" element={<StudioPage />} />
    <Route path="/admin" element={<AdminDashboard />} />
    <Route path="/admin/settings" element={<AdminSettingsPage />} />
    <Route path="*" element={<NotFound />} />
  </Routes></AuthProvider>;
}