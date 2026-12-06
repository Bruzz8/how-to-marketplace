import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from './api';
import { UI_LANGUAGES, translate } from './i18n';

const LanguageContext = createContext({
  locale: 'en',
  timezone: 'UTC',
  t: key => translate('en', key),
  setLocale: async () => {},
  saveError: '',
});

function readSavedLocale() {
  try {
    const value = window.localStorage.getItem('howto.locale');
    return UI_LANGUAGES.some(language => language.code === value) ? value : 'en';
  } catch {
    return 'en';
  }
}

export function LanguageProvider({ session, children }) {
  const [locale, setLocaleState] = useState(readSavedLocale);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    try { window.localStorage.setItem('howto.locale', locale); } catch {}
    document.documentElement.lang = locale;
    document.documentElement.dir = 'ltr';
  }, [locale]);

  useEffect(() => {
    let active = true;
    if (!session?.user?.id) return () => { active = false; };
    apiRequest('/api/auth/me')
      .then(result => {
        const saved = result?.user?.preferredLanguage;
        if (active && UI_LANGUAGES.some(language => language.code === saved)) setLocaleState(saved);
        if (active && result?.user?.timezone) setTimezone(result.user.timezone);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [session?.user?.id, timezone]);

  const setLocale = useCallback(async nextLocale => {
    if (!UI_LANGUAGES.some(language => language.code === nextLocale)) return;
    setLocaleState(nextLocale);
    setSaveError('');
    if (!session?.user?.id) return;
    try {
      const currentTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone || 'UTC';
      setTimezone(currentTimezone);
      await apiRequest('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: nextLocale, timezone: currentTimezone }),
      });
    } catch {
      setSaveError('Language changed on this device, but your account preference could not be saved.');
    }
  }, [session?.user?.id]);

  const value = useMemo(() => ({
    locale,
    timezone,
    t: key => translate(locale, key),
    setLocale,
    saveError,
  }), [locale, timezone, setLocale, saveError]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageSwitcher({ className = '' }) {
  const { locale, setLocale, t, saveError } = useLanguage();
  return (
    <label className={'language-switcher ' + className}>
      <span className="sr-only">{t('language.label')}</span>
      <select aria-label={t('language.label')} value={locale} onChange={event => setLocale(event.target.value)}>
        {UI_LANGUAGES.map(language => <option key={language.code} value={language.code}>{language.nativeName}</option>)}
      </select>
      {saveError && <span className="language-save-error" role="status">{saveError}</span>}
    </label>
  );
}
