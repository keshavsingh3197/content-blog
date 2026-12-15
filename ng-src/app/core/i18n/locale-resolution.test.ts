// Run with `npm test` (Node's built-in runner with native type stripping — no test dependency).
// Not part of the Angular build: tsconfig.app.json compiles only what main.ts reaches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  browserLocale,
  buildLocaleCookie,
  intlLocale,
  matchesScript,
  normalizeLocale,
  readCookie,
  resolveLocale,
} from './locale-resolution.ts';
import { FALLBACK_STRINGS_EN, FALLBACK_STRINGS_HI, fallbackString } from './fallback-strings.ts';
import { apiErrorMessage } from './api-error.ts';

// ── Resolution order ───────────────────────────────────────────────────────────────────────────

test('the ks_lang cookie beats everything a visitor did not explicitly choose', () => {
  const r = resolveLocale({ cookie: 'hi', legacy: 'en', languages: ['en-US'], siteDefault: 'en' });
  assert.deepEqual(r, { locale: 'hi', source: 'cookie' });
});

test('the legacy localStorage key is used when there is no cookie', () => {
  const r = resolveLocale({ cookie: null, legacy: 'hi', languages: ['en-GB'], siteDefault: 'en' });
  assert.deepEqual(r, { locale: 'hi', source: 'legacy' });
});

test('the browser language beats the site default for a visitor who never chose', () => {
  assert.deepEqual(resolveLocale({ languages: ['hi-IN', 'en'], siteDefault: 'en' }), { locale: 'hi', source: 'browser' });
  assert.deepEqual(resolveLocale({ languages: ['en-IN'], siteDefault: 'hi' }), { locale: 'en', source: 'browser' });
});

test('navigator.languages is walked in order until a supported base language', () => {
  assert.equal(resolveLocale({ languages: ['fr-FR', 'de', 'hi-IN', 'en-US'] }).locale, 'hi');
  assert.equal(browserLocale(['ta-IN', 'EN-gb']), 'en');
  assert.equal(browserLocale(['fr', 'de']), null);
  assert.equal(browserLocale([]), null);
});

test('the site default applies only when the browser offers nothing supported', () => {
  assert.deepEqual(resolveLocale({ languages: ['fr-FR'], siteDefault: 'hi' }), { locale: 'hi', source: 'default' });
});

test('en is the last resort', () => {
  assert.deepEqual(resolveLocale({}), { locale: 'en', source: 'fallback' });
  assert.deepEqual(resolveLocale({ languages: ['fr'], siteDefault: 'fr' }), { locale: 'en', source: 'fallback' });
});

test('invalid stored values are ignored, not trusted', () => {
  for (const bad of ['fr', 'hi-IN', 'h', '', ' ', 'hindi', '<script>', 'en;', null, undefined]) {
    const r = resolveLocale({ cookie: bad, legacy: bad, languages: ['hi'], siteDefault: 'en' });
    assert.deepEqual(r, { locale: 'hi', source: 'browser' }, `value ${String(bad)}`);
  }
});

test('an invalid cookie falls through to a valid legacy key', () => {
  assert.deepEqual(resolveLocale({ cookie: 'xx', legacy: 'en', languages: ['hi'] }), { locale: 'en', source: 'legacy' });
});

test('a forced locale (admin policy) wins over the visitor', () => {
  assert.deepEqual(resolveLocale({ forced: 'hi', cookie: 'en', languages: ['en'] }), { locale: 'hi', source: 'forced' });
  // An invalid forced value is no policy at all.
  assert.equal(resolveLocale({ forced: 'fr', cookie: 'en' }).source, 'cookie');
});

test('normalizeLocale accepts only hi and en', () => {
  assert.equal(normalizeLocale(' HI '), 'hi');
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(normalizeLocale('en-US'), null);
  assert.equal(normalizeLocale(undefined), null);
});

// ── Cookie ─────────────────────────────────────────────────────────────────────────────────────

test('readCookie finds ks_lang among other cookies', () => {
  assert.equal(readCookie('a=1; ks_lang=hi; b=2', 'ks_lang'), 'hi');
  assert.equal(readCookie('xks_lang=en; ks_lang=hi', 'ks_lang'), 'hi');
  assert.equal(readCookie('a=1', 'ks_lang'), null);
  assert.equal(readCookie('', 'ks_lang'), null);
});

test('the cookie is shared across .keshavsingh.in only on that domain', () => {
  const shared = buildLocaleCookie('hi', 'blog.keshavsingh.in', 'https:');
  assert.match(shared, /^ks_lang=hi; /);
  assert.match(shared, /path=\//);
  assert.match(shared, /max-age=31536000/);
  assert.match(shared, /SameSite=Lax/);
  assert.match(shared, /Domain=\.keshavsingh\.in/);
  assert.match(shared, /Secure/);

  assert.match(buildLocaleCookie('en', 'keshavsingh.in', 'https:'), /Domain=\.keshavsingh\.in/);

  const local = buildLocaleCookie('en', 'localhost', 'http:');
  assert.doesNotMatch(local, /Domain=/);
  assert.doesNotMatch(local, /Secure/);

  // A look-alike host must not try to set the family's domain.
  assert.doesNotMatch(buildLocaleCookie('en', 'evilkeshavsingh.in', 'https:'), /Domain=/);
});

test('Intl uses Indian conventions in both languages', () => {
  assert.equal(intlLocale('hi'), 'hi-IN');
  assert.equal(intlLocale('en'), 'en-IN');
});

// ── Script check (catalogue gaps filled from the other language) ──────────────────────────────

test('matchesScript spots an English sentence in a Hindi bundle and vice versa', () => {
  assert.equal(matchesScript('Reading list', 'hi'), false);
  assert.equal(matchesScript('पठन सूची', 'hi'), true);
  assert.equal(matchesScript('Content Blog — इंजीनियरिंग ज्ञानकोश', 'hi'), true);
  assert.equal(matchesScript('42 · —', 'hi'), true);
  assert.equal(matchesScript('पठन सूची', 'en'), false);
  assert.equal(matchesScript('Reading list', 'en'), true);
});

// ── Built-in tables ────────────────────────────────────────────────────────────────────────────

test('every built-in key has both an English and a Hindi value', () => {
  assert.deepEqual(Object.keys(FALLBACK_STRINGS_HI).sort(), Object.keys(FALLBACK_STRINGS_EN).sort());
  for (const [key, value] of Object.entries(FALLBACK_STRINGS_HI)) {
    assert.ok(value.trim(), `${key} is empty in hi`);
    assert.ok(FALLBACK_STRINGS_EN[key]?.trim(), `${key} is empty in en`);
  }
});

test('Hindi and English values use the same placeholders', () => {
  const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
  for (const key of Object.keys(FALLBACK_STRINGS_EN)) {
    assert.deepEqual(names(FALLBACK_STRINGS_HI[key]), names(FALLBACK_STRINGS_EN[key]), key);
  }
});

test('Hindi values are Devanagari and English values are not', () => {
  for (const [key, value] of Object.entries(FALLBACK_STRINGS_HI)) {
    // "URL" is the term Hindi interfaces use as well.
    assert.ok(matchesScript(value, 'hi') || value === 'URL', `${key} is not Hindi: ${value}`);
  }
  for (const [key, value] of Object.entries(FALLBACK_STRINGS_EN)) {
    assert.ok(matchesScript(value, 'en'), `${key} is not English: ${value}`);
  }
});

test('fallbackString interpolates in the requested language', () => {
  assert.equal(fallbackString('blog.admin.editItem', 'hi', { name: 'X' }), 'X संपादित करें');
  assert.equal(fallbackString('blog.admin.editItem', 'en', { name: 'X' }), 'Edit X');
  assert.equal(fallbackString('no.such.key', 'hi'), undefined);
});

// ── API errors ─────────────────────────────────────────────────────────────────────────────────

test('an API error code maps to a blog.errors key with its parameters', () => {
  assert.deepEqual(apiErrorMessage({ status: 400, error: { error: 'x', code: 'fileTooLarge', maxMb: 5 } }), {
    key: 'blog.errors.fileTooLarge',
    params: { maxMb: 5 },
  });
  assert.equal(apiErrorMessage({ status: 409, error: { code: 'slugExists' } }).key, 'blog.errors.slugExists');
});

test('a malformed code is ignored and status or the fallback decides', () => {
  assert.equal(apiErrorMessage({ status: 400, error: { code: '../x' } }, 'fallback.key').key, 'fallback.key');
  assert.equal(apiErrorMessage({ status: 429, error: 'Too many' }).key, 'blog.errors.tooMany');
  assert.equal(apiErrorMessage(null).key, 'blog.errors.generic');
});

test('every code the API sends has text in both languages', () => {
  const codes = [
    'unknownPath', 'commentTooShort', 'commentingDisabled', 'editWindowClosed', 'notAPath', 'userIdRequired',
    'cannotBanSelf', 'slugExists', 'noFile', 'fileTooLarge', 'unsupportedFileType', 'fileContentMismatch',
    'duplicateValue', 'invalidRequest', 'invalidJson',
  ];
  for (const code of codes) {
    assert.ok(FALLBACK_STRINGS_EN[`blog.errors.${code}`], `en ${code}`);
    assert.ok(FALLBACK_STRINGS_HI[`blog.errors.${code}`], `hi ${code}`);
  }
});
