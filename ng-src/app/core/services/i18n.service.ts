import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, from } from 'rxjs';
import {
  CONFIG_KEYS,
  LocaleStorage,
  LocalizationClient,
  PublicLocale,
  TranslationBundle,
} from '@keshavsingh3197/web-config';
import { IDP_BASE } from '../api.config';
import { RuntimeConfigService } from './runtime-config.service';
import { fallbackString } from '../i18n/fallback-strings';
import {
  LOCALE_COOKIE,
  ResolvedLocale,
  SupportedLocale,
  buildLocaleCookie,
  intlLocale,
  matchesScript,
  normalizeLocale,
  readCookie,
  resolveLocale,
} from '../i18n/locale-resolution';

export type { TranslationBundle } from '@keshavsingh3197/web-config';
export type { SupportedLocale } from '../i18n/locale-resolution';

/** The config default for this app's legacy `localStorage` key (`i18n.persistkey`). */
const DEFAULT_LEGACY_KEY = 'ks_locale';

/** Offered when the server's manifest has not answered, so the picker still works. */
const BUILTIN_LOCALES: readonly PublicLocale[] = [
  {
    code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', direction: 'ltr', icon: '',
    isDefault: false, dateFormat: '', numberFormat: '', currencyCode: 'INR',
  },
  {
    code: 'en', nativeName: 'English', englishName: 'English', direction: 'ltr', icon: '',
    isDefault: false, dateFormat: '', numberFormat: '', currencyCode: 'INR',
  },
];

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Storage can throw on access in private mode / a sandboxed frame.
    return null;
  }
}

/**
 * The Angular adapter over {@link LocalizationClient}. Text comes from the identity provider's
 * catalogue (`GET /api/i18n/bundle/{locale}`), not from this build, so a wording fix is a database
 * edit.
 *
 * In a template: `{{ i18n.t('blog.nav.home') }}` or the `t` pipe. `t()` reads signals, so switching
 * language re-renders every string in place — no reload, no lost scroll position.
 *
 * **Which language.** Only `hi` and `en`. The order (see `core/i18n/locale-resolution.ts`) is the
 * shared `ks_lang` cookie → this app's legacy `localStorage` key → the browser/system language →
 * the configured default → `en`. It is resolved here, synchronously, before any request, and handed
 * to the shared client through a custom {@link LocaleStorage}: the client's own resolution only
 * consulted the browser after its manifest had loaded, so a slow or failed manifest put every
 * visitor on the default language regardless of their browser.
 *
 * **What renders.** Catalogue (only while its bundle is in the active language, and only when the
 * text is in that language's script) → the built-in table for the active language
 * (`core/i18n/fallback-strings.ts`) → the key. Each language has its own built-in table, so a key the
 * catalogue has not translated yet renders in Hindi for a Hindi reader instead of in English.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private config = inject(RuntimeConfigService);

  /** The language this visitor gets. Resolved before the first request; changed by a pick. */
  private readonly requested = signal<SupportedLocale>(this.resolve().locale);

  /**
   * Hands the resolved language to the shared client. `getItem` is the only read the client makes
   * (to pick its initial language), so it answers with the resolution above rather than with one
   * raw stored value; `setItem` records an explicit pick in the cookie and the legacy key.
   */
  private readonly storage: LocaleStorage = {
    getItem: () => this.requested(),
    setItem: (key, value) => this.remember(value, key),
  };

  /** Only the public site's bundles: the admin app's strings are never fetched here. */
  private readonly client = new LocalizationClient({
    apiBase: inject(IDP_BASE),
    namespaces: ['common', 'blog', 'brand'],
    config: this.config.runtime,
    storage: this.storage,
    // `lang` follows the requested language (below), which can differ from what the server served.
    applyDocumentLanguage: false,
  });

  private readonly bundle = signal<TranslationBundle | null>(null);

  /** The active language: `hi` or `en`, never empty — known before any bundle has loaded. */
  readonly locale = computed<SupportedLocale>(() => this.requested());

  /** Both supported languages are left-to-right. */
  readonly direction = computed<'ltr' | 'rtl'>(() => 'ltr');

  /** The bundle, but only while it is in the language the visitor asked for. */
  private readonly activeBundle = computed(() => {
    const b = this.bundle();
    return b && normalizeLocale(b.locale) === this.requested() ? b : null;
  });

  /** True once the catalogue for the active language is in hand. */
  readonly ready = computed(() => this.activeBundle() !== null);

  /** The `Intl` tag for dates and numbers: `hi-IN` / `en-IN`. */
  readonly intlLocale = computed(() => intlLocale(this.requested()));

  /** The languages to offer: the enabled ones this site supports, or both when that is unknown. */
  readonly locales = computed<PublicLocale[]>(() => {
    this.config.config();
    this.bundle();
    const served = this.client.locales.filter(l => normalizeLocale(l.code) !== null);
    return served.length ? served : [...BUILTIN_LOCALES];
  });

  /** True unless an admin turned the picker off, or only one supported language is enabled. */
  readonly showPicker = computed(
    () => this.config.bool(CONFIG_KEYS.i18nShowLanguagePicker, true) && this.locales().length > 1
  );

  constructor() {
    // `lang` drives screen-reader pronunciation, hyphenation and font selection; the title and the
    // description are what a tab, a bookmark and a share preview show.
    effect(() => {
      const root = document.documentElement;
      root.setAttribute('lang', this.requested());
      root.setAttribute('dir', this.direction());

      document.title = this.t('blog.meta.title');
      const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (description) description.setAttribute('content', this.t('blog.meta.description'));
    });

    const off = this.client.onChange((value) => this.bundle.set(value));
    inject(DestroyRef).onDestroy(() => {
      off();
      this.client.dispose();
    });
  }

  /**
   * Loads the manifest and the active language's bundle. Call once, after the config has loaded:
   * the configured default and the legacy storage key are config values, so the language is
   * re-resolved here with them.
   */
  init(): Observable<TranslationBundle | null> {
    const resolved = this.resolve();
    this.requested.set(resolved.locale);
    // A choice found only under the legacy key is copied to the shared cookie, so the other
    // keshavsingh.in apps see it too.
    if (resolved.source === 'legacy') this.remember(resolved.locale);
    return from(this.client.init());
  }

  /** The visitor picked a language: remember it everywhere, switch now, then fetch its strings. */
  use(code: string): void {
    const locale = normalizeLocale(code);
    if (!locale) return;
    this.remember(locale);
    this.requested.set(locale);
    void this.client.use(locale);
  }

  /**
   * Translates a key, interpolating `{name}` placeholders.
   *
   * Catalogue (when its bundle is in the active language) → the active language's built-in table
   * → the key itself.
   */
  t(key: string, params?: Record<string, string | number>): string {
    const locale = this.requested();
    const builtIn = () => fallbackString(key, locale, params);
    if (this.activeBundle()) {
      const translated = this.client.t(key, params);
      if (translated !== key) {
        // The server fills an untranslated key from the other language; prefer our own text for
        // this language over a sentence in the wrong script (see `matchesScript`).
        return matchesScript(translated, locale) ? translated : (builtIn() ?? translated);
      }
    }
    return builtIn() ?? key;
  }

  /** Resolves a config entry that holds a translation key; a plain entry is returned as-is. */
  configText(key: string, fallback = ''): string {
    this.config.config();
    const raw = this.config.text(key, fallback);
    if (!raw) return fallback;
    if (!this.config.isLocalized(key)) return raw;
    const text = this.t(raw);
    return text === raw ? fallback || raw : text;
  }

  /**
   * True when the catalogue itself defines `key` for the active language. Used where the UI would
   * rather render nothing than a placeholder.
   */
  has(key: string): boolean {
    return this.activeBundle() !== null && this.client.t(key) !== key;
  }

  /** A date in the active language (`hi-IN` / `en-IN`). */
  formatDate(value: string | Date | null | undefined, options?: Intl.DateTimeFormatOptions): string {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(this.intlLocale(), {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      ...options,
    }).format(date);
  }

  /** A number in the active language (`hi-IN` / `en-IN`). */
  formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    return new Intl.NumberFormat(this.intlLocale(), options).format(value);
  }

  // ---------------------------------------------------------------------------------------------

  private legacyKey(): string {
    return this.config.text(CONFIG_KEYS.i18nPersistKey, DEFAULT_LEGACY_KEY) || DEFAULT_LEGACY_KEY;
  }

  private resolve(): ResolvedLocale {
    let cookie: string | null = null;
    try {
      cookie = readCookie(document.cookie, LOCALE_COOKIE);
    } catch {
      // A sandboxed document can throw on cookie access.
    }

    let legacy: string | null = null;
    try {
      legacy = safeLocalStorage()?.getItem(this.legacyKey()) ?? null;
    } catch {
      legacy = null;
    }

    let languages: readonly string[] = [];
    if (typeof navigator !== 'undefined') {
      languages = navigator.languages?.length ? navigator.languages : [navigator.language ?? ''];
    }

    return resolveLocale({
      cookie,
      legacy,
      languages,
      siteDefault: this.config.config()?.defaultLocale ?? null,
    });
  }

  /** Records an explicit choice in the shared cookie and in this app's legacy key. */
  private remember(value: string, key = this.legacyKey()): void {
    const locale = normalizeLocale(value);
    if (!locale) return;
    try {
      document.cookie = buildLocaleCookie(locale, location.hostname, location.protocol);
    } catch {
      // Cookies blocked: the localStorage copy below still carries the choice on this site.
    }
    try {
      safeLocalStorage()?.setItem(key, locale);
    } catch {
      // Storage unavailable: the choice simply doesn't survive a reload.
    }
  }
}
