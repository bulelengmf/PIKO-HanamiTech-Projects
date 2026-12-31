type OriginEnvironment = { APP_BASE_URL?: string; NODE_ENV?: string; PIKO_DEV_ALLOWED_ORIGINS?: string };

export function isAllowedOrigin(origin: string | null, env: OriginEnvironment): boolean {
  let primary: string;
  try {
    if (!env.APP_BASE_URL) return false;
    primary = new URL(env.APP_BASE_URL).origin;
    if (primary === 'null') return false;
  } catch { return false; }
  if (origin === primary) return true;
  if (!origin || env.NODE_ENV !== 'development') return false;
  return (env.PIKO_DEV_ALLOWED_ORIGINS ?? '').split(',').some(entry => {
    try {
      const value = entry.trim(), url = new URL(value);
      const octets = url.hostname.split('.').map(Number);
      const privateIp = octets.length === 4 && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
        (octets[0] === 10 || octets[0] === 192 && octets[1] === 168 || octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
      return value === origin && value === url.origin && url.protocol === 'http:' &&
        (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || privateIp);
    } catch { return false; }
  });
}
