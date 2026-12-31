import { decodePath } from './decodePath.js';

const detailFallbacks = {
  blog: '/blog',
  projects: '/projects',
  search: '/blog',
};

export function getLanguageSwitchPath({ registration, locale, pathname, targetLocale }) {
  if (registration?.locale === locale && decodePath(registration.pathnames[locale]) === decodePath(pathname)) {
    const alternate = registration.pathnames[targetLocale];
    if (alternate) return alternate;
  }

  const [, section, slug] = pathname.split('/');
  return slug && Object.hasOwn(detailFallbacks, section) ? detailFallbacks[section] : pathname;
}
