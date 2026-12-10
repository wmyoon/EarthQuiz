// The site's own lock, behind Cloudflare Access: a request is let in only with a token that Access signed for
// this site and for the one allowed email address. Anything missing, unset or unreadable is refused, so a
// mistake in the Access settings shows nothing rather than everything.
export type AccessSettings = { team?: string; aud?: string; email?: string };
type Key = JsonWebKey & { kid?: string };
export type FetchKeys = (url: string) => Promise<Key[]>;

const TEAM = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
const KEYS_FOR_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;

export const fetchKeys: FetchKeys = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Access keys: ${response.status}`);
  return ((await response.json()) as { keys: Key[] }).keys;
};

/** Access's public keys, kept for an hour; a key not seen before (Access changes them) is looked for again. */
export const keyStore = (fetcher: FetchKeys) => {
  let keys: Key[] = [];
  let at = -Infinity;
  return async (url: string, kid: string, now: number): Promise<Key | undefined> => {
    const find = () => keys.find((k) => k.kid === kid);
    const stale = now - at > KEYS_FOR_MS;
    if (stale || (!find() && now - at > RETRY_MS)) {
      keys = await fetcher(url);
      at = now;
    }
    return find();
  };
};

const bytes = (base64url: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const parse = (part: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(bytes(part))) as Record<string, unknown>;

export const isAllowed = async (request: Request, settings: AccessSettings, store: ReturnType<typeof keyStore>, now: number): Promise<boolean> => {
  try {
    const { team, aud } = settings;
    const email = settings.email?.trim().toLowerCase();
    if (!team || !TEAM.test(team) || !aud || !email) return false;
    const parts = (request.headers.get('Cf-Access-Jwt-Assertion') ?? '').split('.');
    if (parts.length !== 3) return false;
    const header = parse(parts[0]);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return false;
    const jwk = await store(`https://${team}/cdn-cgi/access/certs`, header.kid, now);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) return false;
    const claims = parse(parts[1]);
    const seconds = now / 1000;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return (
      claims.iss === `https://${team}` &&
      audiences.includes(aud) &&
      typeof claims.exp === 'number' && claims.exp > seconds &&
      (claims.nbf === undefined || (typeof claims.nbf === 'number' && claims.nbf <= seconds + 60)) &&
      typeof claims.email === 'string' && claims.email.toLowerCase() === email
    );
  } catch {
    return false;
  }
};
