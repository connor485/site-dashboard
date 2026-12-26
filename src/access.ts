// Checks the signed pass Cloudflare Access adds to each request. Anything unexpected means no entry.
const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64(s)));
type Key = JsonWebKey & { kid: string };

export async function allowed(req: Request, team: string, aud: string, now = Date.now()): Promise<boolean> {
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud) return false;
  const token = req.headers.get('cf-access-jwt-assertion');
  const parts = token?.split('.') ?? [];
  if (parts.length !== 3) return false;
  try {
    const head = json(parts[0]), claims = json(parts[1]);
    if (head.alg !== 'RS256' || claims.iss !== `https://${team}`) return false;
    if (![claims.aud].flat().includes(aud)) return false;
    if (!(claims.exp * 1000 > now) || (claims.nbf && claims.nbf * 1000 > now + 60_000)) return false;
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } } as RequestInit);
    if (!res.ok) return false;
    const jwk = ((await res.json()) as { keys: Key[] }).keys.find(k => k.kid === head.kid);
    if (!jwk) return false;
    const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, alg, false, ['verify']);
    return await crypto.subtle.verify(alg, key, b64(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch { return false; }
}
