'use client';

import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { getLanguageSwitchPath } from '@/i18n/languageSwitchPath.mjs';

const LocalePathContext = createContext({ registration: null });

export function LocalePathProvider({ children }) {
  const [registration, setRegistration] = useState(null);

  const value = useMemo(
    () => ({ registration, setRegistration }),
    [registration]
  );

  return <LocalePathContext.Provider value={value}>{children}</LocalePathContext.Provider>;
}

export function LocalePathRegistration({ locale, pathnames }) {
  const { setRegistration } = useContext(LocalePathContext);

  useLayoutEffect(() => {
    const current = { locale, pathnames };
    setRegistration?.(current);
    return () => setRegistration?.((registered) => registered === current ? null : registered);
  }, [locale, pathnames, setRegistration]);

  return null;
}

export function useLanguageSwitchPath({ locale, pathname, targetLocale }) {
  const { registration } = useContext(LocalePathContext);
  return getLanguageSwitchPath({ registration, locale, pathname, targetLocale });
}
