// Stand-ins for Cloudflare D1, Cloudflare Access and Google, so the real Worker code runs end to end on a laptop.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { addDays, dayIn } from '../src/index.ts';

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_real_visits.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_leads.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0005_sync_errors.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0007_social.sql', import.meta.url), 'utf8'));
  let queue: Promise<void> = Promise.resolve(); // D1 runs batches one after another
  const prepare = (sql: string) => {
    let args: any[] = [];
    const s: any = {
      bind: (...a: any[]) => { args = a; return s; },
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      first: async () => db.prepare(sql).get(...args) ?? null,
      run: async () => db.prepare(sql).run(...args),
    };
    return s;
  };
  return { prepare, batch: (l: any[]) => (queue = queue.catch(() => {}).then(async () => { db.exec('BEGIN'); try { for (const s of l) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } })), raw: db } as any;
}

const rsa = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
export const TEAM = 'test.cloudflareaccess.com', AUD = 'aud-1';
const access = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']) as CryptoKeyPair;
const other = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']) as CryptoKeyPair;
const google = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']) as CryptoKeyPair;
const pem = Buffer.from(await crypto.subtle.exportKey('pkcs8', google.privateKey)).toString('base64');
export const SERVICE_ACCOUNT = JSON.stringify({ client_email: 'dash@test.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----\n` });

export async function pass(over: Record<string, unknown> = {}, forged = false) {
  const p = [{ alg: 'RS256', kid: 'k1' }, { iss: `https://${TEAM}`, aud: [AUD], exp: Date.now() / 1000 + 600, ...over }].map(o => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.');
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', (forged ? other : access).privateKey, new TextEncoder().encode(p));
  return `${p}.${Buffer.from(sig).toString('base64url')}`;
}

export const FORTY = 'G-FORTYTEST'; // stands in for Forty North's measurement ID
// visits(property, daysAgo) and event(property, daysAgo) describe a made-up site.
export type World = { visits: (p: string, ago: number) => number; events: (p: string, ago: number) => Record<string, number>; status?: (p: string) => number; calls: string[]; tokenOk?: boolean; keyVerified?: boolean };
export function install(w: World) {
  const today = dayIn('America/Denver', Date.now());
  const ago = (s: string) => s === 'today' ? 0 : s === 'yesterday' ? 1 : parseInt(s);
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input); w.calls.push(url);
    const ok = (b: unknown, status = 200) => Response.json(b, { status });
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) return ok({ keys: [{ ...(await crypto.subtle.exportKey('jwk', access.publicKey)), kid: 'k1' }] });
    if (url === 'https://oauth2.googleapis.com/token') {
      const [h, c, s] = String(init.body.get('assertion')).split('.');
      w.keyVerified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', google.publicKey, Buffer.from(s, 'base64url'), new TextEncoder().encode(`${h}.${c}`));
      return w.tokenOk === false ? ok({ error: 'invalid_grant' }, 400) : ok({ access_token: 't' });
    }
    if (url.includes('/accountSummaries')) return ok({ accountSummaries: [{ propertySummaries: [{ property: 'properties/111' }, { property: 'properties/222' }, { property: 'properties/333' }] }] });
    if (url.endsWith('/properties/111/dataStreams')) return ok({ dataStreams: [{ webStreamData: { measurementId: 'G-NOTTHIS' } }] });
    if (url.endsWith('/properties/222/dataStreams')) return ok({ dataStreams: [{ webStreamData: { measurementId: 'G-67B9V6Z9G2' } }] });
    if (url.endsWith('/properties/333/dataStreams')) return ok({ dataStreams: [{ webStreamData: { measurementId: FORTY } }] });
    const m = url.match(/properties\/(\d+):batchRunReports$/);
    if (!m) throw new Error('unexpected request ' + url);
    const p = m[1], status = w.status?.(p) ?? 200;
    if (status !== 200) return ok({ error: { status: 'X' } }, status);
    const { requests } = JSON.parse(init.body);
    if (requests.length > 5) return ok({ error: 'too many' }, 400); // Google's real limit
    const raw = (v: number) => [Math.round(v * .88), v, Math.round(v * 1.7), Math.round(v * .46)].map(value => ({ value: String(value) }));
    const reports = requests.map((r: any) => {
      const filtered = r.dimensionFilter?.andGroup?.expressions[0].filter.stringFilter.value === 'US', four = (v: number) => filtered ? [{ value: String(Math.round(v * .4)) }] : raw(v);
      const dims = (r.dimensions ?? []).map((d: any) => d.name), rows: any[] = [];
      const span = (d: any) => { let n = 0; for (let i = ago(d.startDate); i >= ago(d.endDate); i--) n += w.visits(p, i); return n; };
      if (!dims.length) r.dateRanges.forEach((d: any) => { const v = span(d); if (v) rows.push({ dimensionValues: [{ value: d.name }], metricValues: four(v) }); });
      else if (dims[0] === 'date') for (let i = ago(r.dateRanges[0].startDate); i >= 0; i--) {
        const date = addDays(today, -i).replaceAll('-', '');
        if (dims.length === 1) { const v = w.visits(p, i); if (v) rows.push({ dimensionValues: [{ value: date }], metricValues: four(v) }); }
        else for (const [name, c] of Object.entries(w.events(p, i))) if (r.dimensionFilter.filter.inListFilter.values.includes(name)) rows.push({ dimensionValues: [{ value: date }, { value: name }], metricValues: [{ value: String(c) }] });
      } else {
        if (dims[1] === 'sessionCampaignName') { for (const d of r.dateRanges) [['linkedin / social', 'battery-post', .12], ['outreach / email', 'epc-january', .07], ['signature / email', 'signature', .03], ['google / organic', '(organic)', .2]].forEach(([s, c, k]: any) => { const v = Math.round(span(d) * k * (filtered ? .4 : 1)); if (v) rows.push({ dimensionValues: [s, c, d.name].map(value => ({ value })), metricValues: [{ value: String(v) }] }); }); }
        else if (dims[0] === 'dayOfWeek') { for (const d of r.dateRanges) for (let k = 0; k < 168; k++) { const v = Math.round(span(d) * .4 / 60 * Math.max(0, Math.sin((k % 24 - 7) / 12 * Math.PI)) * (k < 24 || k > 143 ? .3 : 1)); if (v) rows.push({ dimensionValues: [String(Math.floor(k / 24)), String(k % 24).padStart(2, '0'), d.name].map(value => ({ value })), metricValues: [{ value: String(v) }] }); } }
        else { const names = dims[0] === 'city' ? ['Denver', 'Boardman', 'Minneapolis', '(not set)', 'Council Bluffs', 'Chicago'] : dims[0] === 'deviceCategory' ? ['desktop', 'mobile', 'tablet'] : dims[0] === 'pagePath' ? ['/', '/installers/', '/insights/battery-storage-payback-2026/', '/contact/', '/owners/', '/about/'] : ['(direct) / (none)', 'google / organic', 'linkedin.com / referral', 'bing / organic', 'facebook.com / referral'];
        for (const d of r.dateRanges) names.forEach((value, i) => { const v = Math.round(span(d) * [.44, .24, .14, .09, .05, .04][i] * (filtered ? .4 : 1)); if (v && !(filtered && /Boardman|Bluffs/.test(value))) rows.push({ dimensionValues: [{ value }, { value: d.name }], metricValues: [{ value: String(v) }] }); }); }
      }
      return { rows: rows.length ? rows : undefined, metadata: { timeZone: 'America/Denver' } };
    });
    return ok({ reports });
  }) as any;
}
export const environment = (over = {}) => ({ DB: fakeD1(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, GA4_SERVICE_ACCOUNT: SERVICE_ACCOUNT,
  ASSETS: { fetch: async () => new Response('page') }, ...over }) as any;

// Meta's API for one small page with a linked Instagram account.
export function installMeta(o: { small?: boolean; bad?: number; pages?: any[]; noInsta?: boolean; forty?: any[] } = {}) {
  const before = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (i: any, init: any) => {
    const url = String(i); if (!url.startsWith('https://graph.facebook.com/')) return before(i, init);
    asked.push(url); if (/token/i.test(url.replace('access_token,', '').replace('access_token', ''))) throw new Error('key in address');
    const ok = (b: unknown, status = 200) => Response.json(b, { status }), q = new URL(url).searchParams, day = (n: number) => addDays(dayIn('America/Los_Angeles', Date.now()), -n);
    const forty = ['Bearer fk', 'Bearer ft'].includes(new Headers(init?.headers).get('authorization')!);
    if (o.bad && !forty) return ok({ error: { code: o.bad, message: 'x' } }, 400);
    if (url.includes('me/accounts')) return ok({ data: forty ? o.forty ?? [{ id: 'F', name: 'Forty North Energy', followers_count: 7, access_token: 'ft', instagram_business_account: { id: 'G', followers_count: 3 } }] : o.pages ?? [{ id: 'P', name: 'Pearl Street Web Company', followers_count: 41, access_token: 'pt', ...(o.noInsta ? {} : { instagram_business_account: { id: 'I', followers_count: 63 } }) }] });
    if (url.includes('/P/insights')) return ok({ data: o.small ? [] : [{ name: q.get('metric'), values: Array.from({ length: 60 }, (_, k) => ({ value: 5 + (k * 7) % 13, end_time: day(59 - k) + 'T08:00:00+0000' })) }] });
    if (url.includes('/P/posts')) { if (o.small && q.get('fields')!.includes('insights')) return ok({ error: { code: 100 } }, 400); return ok({ data: [{ id: 'P_1', message: 'New site for a Broomfield fence company', created_time: day(4) + 'T18:00:00+0000', permalink_url: 'https://www.facebook.com/P/posts/1', shares: { count: 1 }, reactions: { summary: { total_count: 6 } }, comments: { summary: { total_count: 2 } }, ...(o.small ? {} : { insights: { data: [{ values: [{ value: 140 }] }] } }) }] }); }
    if (url.includes('/I/insights')) return ok(q.get('metric') === 'reach' ? { data: [{ name: 'reach', values: Array.from({ length: 28 }, (_, k) => ({ value: 9 + k % 5, end_time: day(27 - k) + 'T08:00:00+0000' })) }] } : { data: [{ name: 'views', total_value: { value: 20 } }, { name: 'total_interactions', total_value: { value: 3 } }, { name: 'profile_links_taps', total_value: { value: 1 } }] });
    if (url.includes('/I/media')) return ok({ data: [{ id: 'M1', caption: 'Before and after: a salon in Englewood', timestamp: day(6) + 'T18:00:00+0000', permalink: 'https://www.instagram.com/p/1/', like_count: 11, comments_count: 2, insights: { data: [{ name: 'views', values: [{ value: 210 }] }, { name: 'saved', values: [{ value: 1 }] }, { name: 'shares', values: [{ value: 0 }] }] } }] });
    if (/\/[FG]\/(insights|posts|media)/.test(url)) return ok({ data: [] });
    throw new Error('unexpected ' + url);
  }) as any;
  return asked;
}
