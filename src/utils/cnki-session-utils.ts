const CNKI_SESSION_URLS = [
  'https://kns.cnki.net/',
  'https://www.cnki.net/',
  'https://chn.oversea.cnki.net/'
];
const CNKI_COOKIE_DOMAIN_RE = /(^|\.)cnki\.net$/i;

export interface CnkiSessionCredentials {
  cookie: string;
  userAgent: string;
  cookieCount: number;
}

interface RuntimeCookie {
  name: string;
  value: string;
  domain?: string;
}

function safeRequire(moduleName: string): unknown {
  try {
    const win = typeof window !== 'undefined' ? window : undefined;
    const winRequire = win ? (win as unknown as { require?: (m: string) => unknown }).require : undefined;
    if (typeof winRequire === 'function') {
      return winRequire(moduleName);
    }
  } catch {
    // ignore
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require(moduleName);
  } catch {
    return null;
  }
}

function getRuntimeUserAgent(): string {
  if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
    return navigator.userAgent;
  }
  return '';
}

export async function readCnkiSessionCredentials(): Promise<CnkiSessionCredentials> {
  const userAgent = getRuntimeUserAgent();

  try {
    const electron = safeRequire('electron') as {
      session?: {
        defaultSession?: {
          cookies?: {
            get: (filter: Record<string, unknown>) => Promise<RuntimeCookie[]>;
          };
        };
      };
      remote?: {
        session?: {
          defaultSession?: {
            cookies?: {
              get: (filter: Record<string, unknown>) => Promise<RuntimeCookie[]>;
            };
          };
        };
      };
    } | null;

    const cookieApi =
      electron?.session?.defaultSession?.cookies ||
      electron?.remote?.session?.defaultSession?.cookies;
    if (!cookieApi || typeof cookieApi.get !== 'function') {
      return {
        cookie: '',
        userAgent,
        cookieCount: 0
      };
    }

    const mergedCookieMap = new Map<string, string>();
    for (const url of CNKI_SESSION_URLS) {
      const cookies = await cookieApi.get({ url });
      cookies.forEach((cookie) => {
        if (!cookie?.name) return;
        if (!mergedCookieMap.has(cookie.name)) {
          mergedCookieMap.set(cookie.name, cookie.value || '');
        }
      });
    }

    if (mergedCookieMap.size === 0) {
      const allCookies = await cookieApi.get({});
      allCookies
        .filter(cookie => CNKI_COOKIE_DOMAIN_RE.test((cookie.domain || '').trim()))
        .forEach((cookie) => {
          if (!cookie?.name) return;
          if (!mergedCookieMap.has(cookie.name)) {
            mergedCookieMap.set(cookie.name, cookie.value || '');
          }
        });
    }

    const cookie = Array.from(mergedCookieMap.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');

    return {
      cookie,
      userAgent,
      cookieCount: mergedCookieMap.size
    };
  } catch (error) {
    const moduleMissing = (error as { code?: string })?.code === 'MODULE_NOT_FOUND';
    if (!moduleMissing) {
      console.warn('[CNKI] 读取 Electron 会话 Cookie 失败:', error);
    }
    return {
      cookie: '',
      userAgent,
      cookieCount: 0
    };
  }
}
