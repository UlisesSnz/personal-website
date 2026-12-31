import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLanguageSwitchPath } from './languageSwitchPath.mjs';

const articlePath = { locale: 'es', pathname: '/blog/aviso-es', targetLocale: 'en' };

test('uses the destination listing before localized detail paths are registered', () => {
  assert.equal(getLanguageSwitchPath({ ...articlePath, registration: null }), '/blog');
  assert.equal(getLanguageSwitchPath({ ...articlePath, pathname: '/projects/sitio' }), '/projects');
  assert.equal(getLanguageSwitchPath({ ...articlePath, pathname: '/search/css' }), '/blog');
  assert.equal(getLanguageSwitchPath({ ...articlePath, pathname: '/contact' }), '/contact');
});

test('uses only paths registered for the current locale and detail', () => {
  const registration = { locale: 'es', pathnames: { es: '/blog/aviso-es', en: '/blog/announcement' } };

  assert.equal(getLanguageSwitchPath({ ...articlePath, registration }), '/blog/announcement');
  assert.equal(getLanguageSwitchPath({ ...articlePath, pathname: '/blog/otro', registration }), '/blog');
  assert.equal(getLanguageSwitchPath({ ...articlePath, locale: 'en', registration }), '/blog');
});

test('handles encoded slugs and uses the safe path supplied for an unlisted translation', () => {
  const registration = { locale: 'es', pathnames: { es: '/blog/diseño', en: '/blog' } };
  assert.equal(getLanguageSwitchPath({ ...articlePath, pathname: '/blog/dise%C3%B1o', registration }), '/blog');
  assert.equal(getLanguageSwitchPath({
    ...articlePath,
    pathname: '/blog/dise%C3%B1o',
    registration: { ...registration, pathnames: { ...registration.pathnames, en: '/blog/design' } },
  }), '/blog/design');
});
