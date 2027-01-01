import { EVENTS, PERIODS } from './sites.ts';

export class SyncError extends Error {
  state: 'setup' | 'error';
  detail: string;
  constructor(state: 'setup' | 'error', message: string, detail = '') { super(message); this.state = state; this.detail = detail; }
}
export type Totals = { users: number; sessions: number; views: number; engaged: number; real: number };
export type Ranked = { name: string; value: number }[];
export type Split = { name: string; all: number; real: number }[];
export type Mix = Record<'source' | 'page' | 'city' | 'device', Split>;
// hours: real visits by weekday and hour, Sunday 00:00 first, 168 numbers.
export type Snapshot = { current: Totals; previous: Totals; sources: Ranked; pages: Ranked; mix?: Mix; hours?: number[]; links?: Split };
export type Day = Totals & { date: string };
export type Pull = { timeZone: string; days: Day[]; events: { date: string; name: string; count: number }[]; snapshots: Record<number, Snapshot> };

const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function googleToken(secret: string): Promise<string> {
  let sa: { client_email: string; private_key: string };
  try { sa = JSON.parse(secret); if (!sa.client_email || !sa.private_key) throw 0; }
  catch { throw new SyncError('setup', 'GA4_SERVICE_ACCOUNT is not a valid key file. Paste the whole JSON file.'); }
  const now = Math.floor(Date.now() / 1000);
  const body = [{ alg: 'RS256', typ: 'JWT' }, { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }]
    .map(o => b64url(enc.encode(JSON.stringify(o)))).join('.');
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, alg, false, ['sign']);
  const assertion = `${body}.${b64url(await crypto.subtle.sign(alg, key, enc.encode(body)))}`;
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!res.ok) throw new SyncError('setup', 'Google rejected the service account key. It may have been deleted.');
  return ((await res.json()) as { access_token: string }).access_token;
}

// Google answers 429 for several different limits and 5xx when it is busy. Both usually clear within seconds.
export const RETRY = { waits: [2_000, 8_000] };
async function google<T>(token: string, url: string, body?: unknown, tries = 0): Promise<T> {
  const res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (res.ok) return (await res.json()) as T;
  const detail = `${res.status} ${await res.text()}`.replace(/\s+/g, ' ').slice(0, 1000);
  if ((res.status === 429 || res.status >= 500) && tries < RETRY.waits.length) {
    console.warn(JSON.stringify({ event: 'google_retry', try: tries + 1, detail }));
    await new Promise(r => setTimeout(r, RETRY.waits[tries]));
    return google(token, url, body, tries + 1);
  }
  if (/SERVICE_DISABLED|has not been used in project/.test(detail)) throw new SyncError('setup', `Turn on the Google Analytics ${url.includes('admin') ? 'Admin' : 'Data'} API in the Google Cloud project that holds the service account.`, detail);
  if (res.status === 403) throw new SyncError('setup', 'Google says the dashboard cannot read this property. Add the service account as a Viewer in GA4.', detail);
  if (res.status === 429) throw new SyncError('error', 'Google is limiting how often the dashboard can ask for data. It keeps trying every hour, and no visits are lost.', detail);
  throw new SyncError('error', `Google Analytics returned an error (${res.status}). The dashboard keeps trying every hour.`, detail);
}

// Finds the numeric property ID behind a G- measurement ID, among the properties the service account can see.
export async function findProperty(token: string, measurementId: string): Promise<string> {
  const api = 'https://analyticsadmin.googleapis.com/v1beta/';
  let page = '';
  do {
    const r = await google<{ accountSummaries?: { propertySummaries?: { property: string }[] }[]; nextPageToken?: string }>(token, `${api}accountSummaries?pageSize=200&pageToken=${encodeURIComponent(page)}`);
    for (const p of (r.accountSummaries ?? []).flatMap(a => a.propertySummaries ?? [])) {
      const s = await google<{ dataStreams?: { webStreamData?: { measurementId?: string } }[] }>(token, `${api}${p.property}/dataStreams`);
      if (s.dataStreams?.some(d => d.webStreamData?.measurementId === measurementId)) return p.property.replace('properties/', '');
    }
    page = r.nextPageToken ?? '';
  } while (page);
  throw new SyncError('setup', `The dashboard cannot see the GA4 property for ${measurementId}. Add the service account as a Viewer in GA4.`);
}

type Row = { dimensionValues?: { value: string }[]; metricValues: { value: string }[] };
type Report = { rows?: Row[]; metadata?: { timeZone?: string } };
const METRICS = ['totalUsers', 'sessions', 'screenPageViews', 'engagedSessions'].map(name => ({ name }));
const totals = (r?: Row): Totals => { const [users, sessions, views, engaged] = (r?.metricValues ?? []).map(m => Number(m.value) || 0); return { users: users ?? 0, sessions: sessions ?? 0, views: views ?? 0, engaged: engaged ?? 0, real: 0 }; };
// A likely real visit stayed over 10 seconds, saw a second page or did something that counts (GA4 calls that engaged),
// came from the United States (the only place Connor sells), and did not come from a cloud data center
// or a screen size that only automated browsers use.
// Set from the December 2026 traffic: 61 of 220 Solara Pro visits came from Boardman (Amazon), none engaged.
const BOT_CITIES = ['Boardman', 'The Dalles', 'Council Bluffs', 'Ashburn'];
// Connor lives here, so these visits are most likely his own. Leads are counted separately and are not affected.
// A site can set its own list (ownCities in src/sites.ts).
const OWN_CITIES = ['Broomfield'];
const BOT_SCREENS = ['800x600', '1024x1024', '1280x1200', '1280x1280', '1600x1200'];
const inList = (fieldName: string, values: string[]) => ({ filter: { fieldName, inListFilter: { values } } });
const real = (own: string[]) => ({ andGroup: { expressions: [
  { filter: { fieldName: 'countryId', stringFilter: { value: 'US' } } },
  { notExpression: { orGroup: { expressions: [inList('city', [...BOT_CITIES, ...own]), inList('screenResolution', BOT_SCREENS)] } } },
] } });
const STAYED = [{ name: 'engagedSessions' }];
const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export async function pullGa4(token: string, property: string, backfillDays: number, ownCities = OWN_CITIES): Promise<Pull> {
  const REAL = real(ownCities);
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`;
  const run = async (requests: unknown[]) => (await google<{ reports: Report[] }>(token, url, { requests })).reports;
  const recent = [{ startDate: `${backfillDays}daysAgo`, endDate: 'today' }];
  // Compared periods are full days, ending yesterday, so a half-finished today never looks like a drop.
  const span = (n: number) => [{ startDate: `${n}daysAgo`, endDate: 'yesterday', name: 'current' }];
  const both = (n: number) => [...span(n), { startDate: `${n * 2}daysAgo`, endDate: `${n + 1}daysAgo`, name: 'previous' }];
  // One report covers all three periods; Google adds the period's name as the last dimension.
  const periods = PERIODS.map(n => ({ startDate: `${n}daysAgo`, endDate: 'yesterday', name: `p${n}` }));
  const by = (metric: string, real: boolean, ...dimensions: string[]) => ({ dateRanges: periods, dimensions: dimensions.map(name => ({ name })), metrics: [{ name: metric }], ...(real ? { dimensionFilter: REAL } : {}), orderBys: [{ metric: { metricName: metric }, desc: true }], limit: '2000' });
  const DIMS = { source: 'sessionSourceMedium', page: 'pagePath', city: 'city', device: 'deviceCategory' };

  const TAGGED = ['sessionSourceMedium', 'sessionCampaignName'];

  // One batch at a time: Google allows only 10 questions at once per site, and each batch holds up to 5.
  const batches = [[
      { dateRanges: recent, dimensions: [{ name: 'date' }], metrics: METRICS, limit: '1000' },
      { dateRanges: recent, dimensions: [{ name: 'date' }, { name: 'eventName' }], metrics: [{ name: 'eventCount' }], limit: '10000',
        dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: Object.keys(EVENTS) } } } },
      ...PERIODS.map(n => ({ dateRanges: both(n), metrics: METRICS })),
    ],
    [...Object.values(DIMS).map(d => by('sessions', false, d)), by('sessions', false, ...TAGGED)],
    [...Object.values(DIMS).map(d => by('engagedSessions', true, d)), by('engagedSessions', true, 'dayOfWeek', 'hour')],
    [{ dateRanges: recent, dimensions: [{ name: 'date' }], metrics: STAYED, dimensionFilter: REAL, limit: '1000' }, ...PERIODS.map(n => ({ dateRanges: both(n), metrics: STAYED, dimensionFilter: REAL })), by('engagedSessions', true, ...TAGGED)],
  ];
  const answers: Report[][] = [];
  for (const q of batches) answers.push(await run(q));
  const [a, b, c, d] = answers;

  const rowsIn = (r: Report, n: number) => (r.rows ?? []).filter(x => x.dimensionValues!.at(-1)!.value === `p${n}`);
  const split = (i: number, n: number): Split => {
    const out = new Map(rowsIn(b[i], n).map(x => [x.dimensionValues![0].value, { name: x.dimensionValues![0].value, all: Number(x.metricValues[0].value), real: 0 }]));
    for (const x of rowsIn(c[i], n)) { const name = x.dimensionValues![0].value, o = out.get(name) ?? { name, all: 0, real: 0 }; o.real = Number(x.metricValues[0].value); o.all = Math.max(o.all, o.real); out.set(name, o); }
    return [...out.values()].filter(x => x.all).sort((x, y) => y.real - x.real || y.all - x.all).slice(0, 40);
  };
  // Visits that arrived through a tagged link, as "source / medium|campaign". Google's own labels sit in brackets.
  const tagged = (n: number): Split => {
    const key = (x: Row) => `${x.dimensionValues![0].value}|${x.dimensionValues![1].value}`, real = new Map(rowsIn(d[4], n).map(x => [key(x), Number(x.metricValues[0].value)]));
    return rowsIn(b[4], n).filter(x => !x.dimensionValues![1].value.startsWith('(')).map(x => ({ name: key(x), all: Number(x.metricValues[0].value), real: real.get(key(x)) ?? 0 })).filter(x => x.all).sort((x, y) => y.real - x.real || y.all - x.all).slice(0, 60);
  };
  const top = (s: Split): Ranked => s.filter(x => x.real).slice(0, 8).map(x => ({ name: x.name, value: x.real }));
  const realDays = new Map((d[0].rows ?? []).map(r => [r.dimensionValues![0].value, Number(r.metricValues[0].value)]));
  const snapshots: Record<number, Snapshot> = {};
  PERIODS.forEach((n, i) => {
    const row = (r: Report, name: string) => r.rows?.find(x => x.dimensionValues?.at(-1)?.value === name);
    const pick = (name: string) => ({ ...totals(row(a[2 + i], name)), real: Number(row(d[1 + i], name)?.metricValues[0].value ?? 0) });
    snapshots[n] = { current: pick('current'), previous: pick('previous'), sources: [], pages: [] };
    const mix = Object.fromEntries(Object.keys(DIMS).map((k, j) => [k, split(j, n)])) as Mix, hours = Array<number>(168).fill(0);
    for (const x of rowsIn(c[4], n)) hours[Number(x.dimensionValues![0].value) * 24 + Number(x.dimensionValues![1].value)] = Number(x.metricValues[0].value);
    Object.assign(snapshots[n], { sources: top(mix.source), pages: top(mix.page), mix, hours, links: tagged(n) });
  });
  return {
    timeZone: a[0].metadata?.timeZone ?? 'America/Denver',
    days: (a[0].rows ?? []).map(r => ({ date: iso(r.dimensionValues![0].value), ...totals(r), real: realDays.get(r.dimensionValues![0].value) ?? 0 })),
    events: (a[1].rows ?? []).map(r => ({ date: iso(r.dimensionValues![0].value), name: r.dimensionValues![1].value, count: Number(r.metricValues[0].value) })),
    snapshots,
  };
}
