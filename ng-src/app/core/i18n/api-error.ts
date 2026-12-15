/**
 * Turns an API failure into a translation key, so an error reads in the reader's language.
 *
 * The blog API puts a stable machine `code` next to its English `error` sentence on every failure
 * it words deliberately (`{ error, code }`, see `Program.cs`). The code maps to `blog.errors.{code}`;
 * the English sentence is never shown, because a Hindi reader would get English. Anything without a
 * code falls back by HTTP status, then to the caller's generic key — never a raw status or a stack.
 */
export interface ApiErrorMessage {
  key: string;
  params?: Record<string, string | number>;
}

/** Codes are camelCase identifiers; anything else in the body is ignored rather than trusted. */
const CODE_PATTERN = /^[a-zA-Z]{1,40}$/;

interface HttpLikeError {
  status?: number;
  error?: unknown;
}

export function apiErrorMessage(err: unknown, fallbackKey = 'blog.errors.generic'): ApiErrorMessage {
  const e = (err ?? {}) as HttpLikeError;
  const body = (e.error && typeof e.error === 'object' ? e.error : {}) as Record<string, unknown>;

  const code = body['code'];
  if (typeof code === 'string' && CODE_PATTERN.test(code)) {
    const maxMb = body['maxMb'];
    return {
      key: `blog.errors.${code}`,
      params: typeof maxMb === 'number' ? { maxMb } : undefined,
    };
  }

  switch (e.status) {
    case 401: return { key: 'blog.errors.signedOut' };
    case 403: return { key: 'blog.errors.forbidden' };
    case 404: return { key: 'blog.errors.notFound' };
    case 429: return { key: 'blog.errors.tooMany' };
    default: return { key: fallbackKey };
  }
}
