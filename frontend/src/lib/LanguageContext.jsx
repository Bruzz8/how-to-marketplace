import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from './api';
import { UI_LANGUAGES, translate } from './i18n';

const LanguageContext = createContext({
  locale: 'en',
  timezone: 'UTC',
  t: key => translate('en', key),
  setLocale: async () => {},
  setTimezone: async () => {},
  saveError: '',
});

function readSavedTimezone() {
  try {
    const saved = window.localStorage.getItem('howto.timezone');
    if (saved) {
      new Intl.DateTimeFormat('en', { timeZone: saved }).format(new Date(0));
      return saved;
    }
  } catch {}
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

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
  const [timezone, setTimezoneState] = useState(readSavedTimezone);
  const [saveError, setSaveError] = useState('');
  const localeChangeSequence = useRef(0);

  useEffect(() => {
    try { window.localStorage.setItem('howto.locale', locale); } catch {}
    document.documentElement.lang = locale;
    document.documentElement.dir = 'ltr';
  }, [locale]);

  useEffect(() => {
    try { window.localStorage.setItem('howto.timezone', timezone); } catch {}
  }, [timezone]);

  useEffect(() => {
    let active = true;
    if (!session?.user?.id) return () => { active = false; };
    const requestSequence = localeChangeSequence.current;
    apiRequest('/api/preferences')
      .then(result => {
        const saved = result?.preferences?.preferredLanguage;
        if (active && localeChangeSequence.current === requestSequence && UI_LANGUAGES.some(language => language.code === saved)) setLocaleState(saved);
        if (active && result?.preferences?.timezone) setTimezoneState(result.preferences.timezone);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [session?.user?.id]);

  const setLocale = useCallback(async nextLocale => {
    if (!UI_LANGUAGES.some(language => language.code === nextLocale)) return;
    localeChangeSequence.current += 1;
    setLocaleState(nextLocale);
    setSaveError('');
    if (!session?.user?.id) return;
    try {
      await apiRequest('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: nextLocale }),
      });
    } catch {
      setSaveError('language.saveError');
    }
  }, [session?.user?.id]);

  const setTimezone = useCallback(async nextTimezone => {
    if (typeof nextTimezone !== 'string' || nextTimezone.length > 80) return;
    try {
      new Intl.DateTimeFormat('en', { timeZone: nextTimezone }).format(new Date(0));
    } catch {
      setSaveError('language.saveError');
      return;
    }
    setTimezoneState(nextTimezone);
    setSaveError('');
    if (!session?.user?.id) return;
    try {
      await apiRequest('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ timezone: nextTimezone }),
      });
    } catch {
      setSaveError('language.saveError');
    }
  }, [session?.user?.id]);

  const value = useMemo(() => ({
    locale,
    timezone,
    t: key => translate(locale, key),
    setLocale,
    setTimezone,
    saveError,
  }), [locale, timezone, setLocale, setTimezone, saveError]);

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
      {saveError && <span className="language-save-error" role="status">{t(saveError)}</span>}
    </label>
  );
}

export function TimezoneSwitcher({ className = '' }) {
  const { timezone, setTimezone, t, saveError } = useLanguage();
  const options = useMemo(() => {
    const supported = typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : ['UTC', 'Africa/Nairobi', 'Europe/London', 'America/New_York', 'Asia/Tokyo'];
    return [...new Set([timezone, 'UTC', ...supported])].sort();
  }, [timezone]);
  return (
    <label className={'language-switcher ' + className}>
      <span className="sr-only">{t('language.timezone')}</span>
      <select aria-label={t('language.timezone')} value={timezone} onChange={event => setTimezone(event.target.value)}>
        {options.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
      </select>
      {saveError && <span className="language-save-error" role="status">{t(saveError)}</span>}
    </label>
  );
}
