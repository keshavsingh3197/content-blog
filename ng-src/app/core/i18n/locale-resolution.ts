/**
 * Which language the site starts in, and how a visitor's choice is remembered.
 *
 * Pure functions with no Angular or DOM dependency, so `node --test` can exercise them directly
 * (`npm test`) and the pre-boot script in `index.html` can mirror them line for line.
 *
 * The contract is shared by every keshavsingh.in app:
 *
 * 1. Only `hi` and `en` are supported.
 * 2. The visitor's explicit choice wins: the shared `ks_lang` cookie, then this app's legacy
 *    `localStorage` key. Anything that is not exactly `hi` or `en` is ignored, not trusted.
 * 3. Otherwise the browser / system language: the first entry of `navigator.languages` whose base
 *    language is `hi` or `en`. This works before the server manifest has loaded.
 * 4. Otherwise the site's configured default (when it is `hi` or `en`), then `en`.
 *
 * A site default must never outrank the browser for a visitor who has not chosen — that was the
 * bug: the shared client only consulted the browser once the manifest had arrived, so a slow or
 * failed manifest put every Hindi-speaking visitor on the default language.
 */

export type SupportedLocale = 'hi' | 'en';

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['hi', 'en'];

/** The cookie every keshavsingh.in app reads and writes, so one choice follows the visitor. */
export const LOCALE_COOKIE = 'ks_lang';

/** One year, in seconds. */
const COOKIE_MAX_AGE = 31536000;

const PARENT_DOMAIN = 'keshavsingh.in';

/** `hi` / `en` for exactly those values (case and surrounding space forgiven), otherwise null. */
export function normalizeLocale(value: string | null | undefined): SupportedLocale | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return v === 'hi' || v === 'en' ? v : null;
}

/** The supported base language of a BCP 47 tag (`hi-IN` → `hi`), or null. */
export function baseLocale(tag: string | null | undefined): SupportedLocale | null {
  if (typeof tag !== 'string') return null;
  return normalizeLocale(tag.split('-')[0]);
}

/** Reads one cookie's value out of a `document.cookie` string. */
export function readCookie(cookieString: string | null | undefined, name: string): string | null {
  if (!cookieString) return null;
  for (const part of cookieString.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** The first browser/system language this site supports, walking the preference list in order. */
export function browserLocale(languages: readonly string[] | null | undefined): SupportedLocale | null {
  for (const tag of languages ?? []) {
    const hit = baseLocale(tag);
    if (hit) return hit;
  }
  return null;
}

export interface LocaleInputs {
  /** Raw `ks_lang` cookie value, if any. */
  cookie?: string | null;
  /** Raw value of this app's legacy `localStorage` key, if any. */
  legacy?: string | null;
  /** `navigator.languages`, or `[navigator.language]` when that is all the browser offers. */
  languages?: readonly string[] | null;
  /** The site's configured default locale. */
  siteDefault?: string | null;
  /** An admin policy that pins every visitor to one language (only where the app has one). */
  forced?: string | null;
}

export type LocaleSource = 'forced' | 'cookie' | 'legacy' | 'browser' | 'default' | 'fallback';

export interface ResolvedLocale {
  locale: SupportedLocale;
  source: LocaleSource;
}

/** Applies the resolution order above. Always returns a supported locale. */
export function resolveLocale(inputs: LocaleInputs): ResolvedLocale {
  const forced = normalizeLocale(inputs.forced);
  if (forced) return { locale: forced, source: 'forced' };

  const cookie = normalizeLocale(inputs.cookie);
  if (cookie) return { locale: cookie, source: 'cookie' };

  const legacy = normalizeLocale(inputs.legacy);
  if (legacy) return { locale: legacy, source: 'legacy' };

  const browser = browserLocale(inputs.languages);
  if (browser) return { locale: browser, source: 'browser' };

  const siteDefault = normalizeLocale(inputs.siteDefault);
  if (siteDefault) return { locale: siteDefault, source: 'default' };

  return { locale: 'en', source: 'fallback' };
}

/**
 * The `Set-Cookie`-style string for `document.cookie`. Shared across `.keshavsingh.in` only when
 * the page is actually served from that domain; anywhere else (localhost, a preview host) it stays
 * host-only, because a browser rejects a Domain attribute the page does not belong to.
 */
export function buildLocaleCookie(locale: SupportedLocale, hostname: string, protocol: string): string {
  const parts = [
    `${LOCALE_COOKIE}=${locale}`,
    'path=/',
    `max-age=${COOKIE_MAX_AGE}`,
    'SameSite=Lax',
  ];
  const host = (hostname || '').toLowerCase();
  if (host === PARENT_DOMAIN || host.endsWith(`.${PARENT_DOMAIN}`)) parts.push(`Domain=.${PARENT_DOMAIN}`);
  if (protocol === 'https:') parts.push('Secure');
  return parts.join('; ');
}

const DEVANAGARI = /[ऀ-ॿ]/;
const LATIN_LETTER = /[A-Za-z]/;

/**
 * Whether a catalogue string is plausibly in `locale`'s own script.
 *
 * The identity provider fills every key a language has not been translated into from its fallback
 * chain, server-side — so a Hindi bundle hands back the *English* sentence for each untranslated
 * key, indistinguishable from a real translation except by script. A Hindi string with Latin
 * letters and no Devanagari at all, or an English string containing Devanagari, is that gap, and
 * the caller swaps in its own built-in text for the language. Text with no letters (numbers,
 * symbols) matches either language.
 */
export function matchesScript(text: string, locale: SupportedLocale): boolean {
  if (locale === 'hi') return DEVANAGARI.test(text) || !LATIN_LETTER.test(text);
  return !DEVANAGARI.test(text);
}

/** The `Intl` locale for dates and numbers: Indian conventions in both languages. */
export function intlLocale(locale: SupportedLocale): string {
  return locale === 'hi' ? 'hi-IN' : 'en-IN';
}
