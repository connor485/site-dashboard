import { allowed } from './access.ts';
import { findProperty, googleToken, pullGa4, SyncError, type Snapshot, type Totals } from './ga4.ts';
import { importFile, socialReport, syncSocial } from './social.ts';
import { EVENTS, PERIODS, SITES, type Site } from './sites.ts';

type Secrets = { GA4_SERVICE_ACCOUNT?: string; META_TOKEN?: string; META_TOKEN_FORTYNORTH?: string };
type E = Env & Secrets;
type SyncRow = { site: string; state: string; message: string; tried_at: number; ok_at: number | null; property_id: string | null; time_zone: string | null };

const ZONE = 'America/Denver';
export const dayIn = (zone: string, at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function syncSite(env: E, site: Site, token: string | null, tokenError: unknown): Promise<void> {
  const known = await env.DB.prepare('SELECT * FROM sync WHERE site = ?').bind(site.id).first<SyncRow>();
  const now = Date.now();
  try {
    if (!site.ga4?.measurementId) throw new SyncError('setup', 'This site has no visitor tracking yet. Add its GA4 measurement ID.');
    if (tokenError) throw tokenError;
    const property = site.ga4.propertyId ?? known?.property_id ?? await findProperty(token!, site.ga4.measurementId);
    // First run loads about 13 months; after that only the last few days, which GA4 is still revising.
    const pull = await pullGa4(token!, property, known?.ok_at ? 7 : 400, site.ownCities);
    const since = addDays(dayIn(pull.timeZone, now), -7);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM events WHERE site = ? AND date >= ?').bind(site.id, known?.ok_at ? since : '0'),
      // One statement per table, fed by JSON, so a full backfill stays inside D1's per-request limits.
      env.DB.prepare(`INSERT OR REPLACE INTO daily (site, date, users, sessions, views, engaged, real)
        SELECT ?1, value->>'date', value->>'users', value->>'sessions', value->>'views', value->>'engaged', value->>'real' FROM json_each(?2)`).bind(site.id, JSON.stringify(pull.days)),
      env.DB.prepare(`INSERT OR REPLACE INTO events (site, date, name, count)
        SELECT ?1, value->>'date', value->>'name', value->>'count' FROM json_each(?2)`).bind(site.id, JSON.stringify(pull.events)),
      ...PERIODS.map(n => env.DB.prepare('INSERT OR REPLACE INTO snapshot (site, days, json) VALUES (?, ?, ?)').bind(site.id, n, JSON.stringify(pull.snapshots[n]))),
      env.DB.prepare('INSERT OR REPLACE INTO sync (site, state, message, tried_at, ok_at, property_id, time_zone) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(site.id, 'ok', '', now, now, property, pull.timeZone),
    ]);
    console.log(JSON.stringify({ event: 'sync', site: site.id, state: 'ok', days: pull.days.length }));
  } catch (e) {
    const known_ = e instanceof SyncError;
    const state = known_ ? e.state : 'error', message = known_ ? e.message : 'The last update failed. The next hourly update will try again.';
    const detail = (known_ && e.detail) || (e instanceof Error ? e.message : String(e));
    console.error(JSON.stringify({ event: 'sync', site: site.id, state, error: detail }));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO sync_errors (site, at, detail) VALUES (?, ?, ?)').bind(site.id, now, detail),
      env.DB.prepare('DELETE FROM sync_errors WHERE at < ?').bind(now - 60 * 864e5),
      env.DB.prepare('INSERT OR REPLACE INTO sync (site, state, message, tried_at, ok_at, property_id, time_zone) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(site.id, state, message, now, known?.ok_at ?? null, known?.property_id ?? null, known?.time_zone ?? null),
    ]);
  }
}

export async function syncAll(env: E): Promise<void> {
  let token: string | null = null, tokenError: unknown = null;
  try {
    if (!env.GA4_SERVICE_ACCOUNT) throw new SyncError('setup', 'Waiting for the Google key. Add GA4_SERVICE_ACCOUNT in the Worker settings.');
    token = await googleToken(env.GA4_SERVICE_ACCOUNT);
  } catch (e) { tokenError = e; }
  await Promise.all(SITES.map(s => syncSite(env, s, token, tokenError)));
}

const NONE: Totals = { users: 0, sessions: 0, views: 0, engaged: 0, real: 0 };

export async function report(env: E, days: number, now = Date.now()) {
  const [sync, snaps] = await Promise.all([
    env.DB.prepare('SELECT * FROM sync').all<SyncRow>(),
    env.DB.prepare('SELECT site, json FROM snapshot WHERE days = ?').bind(days).all<{ site: string; json: string }>(),
  ]);
  const oldest = addDays(dayIn(ZONE, now), -(days * 2 + 2));
  const [daily, events] = await Promise.all([
    env.DB.prepare('SELECT * FROM daily WHERE date >= ? ORDER BY date').bind(oldest).all<Totals & { site: string; date: string }>(),
    env.DB.prepare('SELECT * FROM events WHERE date >= ? ORDER BY date').bind(oldest).all<{ site: string; date: string; name: string; count: number }>(),
  ]);
  const sites = SITES.map(site => {
    const s = sync.results.find(r => r.site === site.id);
    const today = dayIn(s?.time_zone ?? ZONE, now), last = addDays(today, -1), first = addDays(today, -days), prevFirst = addDays(first, -days);
    const rows = new Map(daily.results.filter(r => r.site === site.id).map(r => [r.date, r]));
    const ev = events.results.filter(r => r.site === site.id && EVENTS[r.name]);
    const count = (kind: string, from: string, to: string) => ev.filter(r => EVENTS[r.name].kind === kind && r.date >= from && r.date <= to).reduce((n, r) => n + r.count, 0);
    const line = (from: string) => Array.from({ length: days }, (_, i) => { const date = addDays(from, i); const r = rows.get(date); return { date, real: r?.real ?? 0, sessions: r?.sessions ?? 0, users: r?.users ?? 0, views: r?.views ?? 0, leads: count('lead', date, date), intent: count('intent', date, date) }; });
    const snap = JSON.parse(snaps.results.find(r => r.site === site.id)?.json ?? 'null') as Snapshot | null;
    // Tracking has probably broken when a site that normally gets visits shows none for two full days.
    const before = Array.from({ length: 14 }, (_, i) => rows.get(addDays(today, -3 - i))?.sessions ?? 0).reduce((a, b) => a + b, 0) / 14;
    const quiet = [today, last, addDays(today, -2)].every(d => !(rows.get(d)?.sessions));
    const late = s?.ok_at != null && now - s.ok_at > 3 * 36e5;
    let state = s?.state ?? 'setup', message = s?.message ?? 'Waiting for the first hourly update.';
    // One missed hour fixes itself, so say something only once a site is really behind. Setup problems show at once.
    if (state === 'error' && s?.ok_at != null && !late) { state = 'ok'; message = ''; }
    if (state === 'ok' && before >= 2 && quiet) { state = 'silent'; message = `No visits recorded since ${addDays(today, -3)}. It normally gets about ${Math.round(before)} a day, so check that the tracking tag is still on the site.`; }
    else if (state === 'ok' && late) { state = 'error'; message = 'The hourly update has stopped running.'; }
    const names = [...new Set(ev.filter(r => r.date >= first && r.date <= last).map(r => EVENTS[r.name].label))];
    return {
      id: site.id, name: site.name, url: site.url, color: site.color, state, message, updatedAt: s?.ok_at ?? null, hasData: !!snap,
      links: { ga4: s?.property_id ? `https://analytics.google.com/analytics/web/#/p${s.property_id}/reports` : null, clarity: site.clarity ? `https://clarity.microsoft.com/projects/view/${site.clarity}/dashboard` : null },
      today: rows.get(today)?.real ?? 0,
      current: { ...(snap?.current ?? NONE), leads: count('lead', first, last), intent: count('intent', first, last), sales: count('sale', first, last) },
      previous: { ...(snap?.previous ?? NONE), leads: count('lead', prevFirst, addDays(first, -1)), intent: count('intent', prevFirst, addDays(first, -1)) },
      series: line(first), before: line(prevFirst),
      sources: snap?.sources ?? [], pages: snap?.pages ?? [], mix: snap?.mix ?? null, hours: snap?.hours ?? null, tagged: snap?.links ?? [],
      steps: (site.steps ?? []).map(name => ({ label: EVENTS[name].label, value: ev.filter(r => r.name === name && r.date >= first && r.date <= last).reduce((n, r) => n + r.count, 0) })),
      events: names.map(label => { const m = ev.filter(r => EVENTS[r.name].label === label && r.date >= first && r.date <= last); return { label, kind: EVENTS[m[0].name].kind, value: m.reduce((n, r) => n + r.count, 0) }; }),
    };
  });
  const saved = await env.DB.prepare('SELECT site, created_at, name, email, company, body, emailed FROM leads ORDER BY created_at DESC LIMIT 10').all<{ site: string; created_at: number; name: string; email: string; company: string; body: string; emailed: number }>();
  const messages = saved.results.map(m => ({ ...m, site: SITES.find(s => s.id === m.site)?.name ?? m.site, color: SITES.find(s => s.id === m.site)?.color ?? null }));
  return { days, sites, messages, social: await socialReport(env, days, now) };
}

const HEADERS = {
  'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

export default {
  async fetch(req, env): Promise<Response> {
    if (!(await allowed(req, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD))) {
      return new Response('This dashboard is private. Sign in through Cloudflare Access to open it.', { status: 403, headers: HEADERS });
    }
    const url = new URL(req.url);
    if (url.pathname === '/api/data' && req.method === 'GET') {
      const days = Number(url.searchParams.get('days') ?? 30);
      if (!PERIODS.includes(days as 30)) return reply({ error: 'days must be 7, 30 or 90' }, 400);
      return reply(await report(env, days));
    }
    if (url.pathname === '/api/refresh' && req.method === 'POST') {
      if (req.headers.get('x-dashboard') !== '1') return reply({ error: 'Not allowed' }, 403);
      const last = await env.DB.prepare('SELECT MAX(tried_at) AS t FROM sync').first<{ t: number | null }>();
      const wait = 60_000 - (Date.now() - (last?.t ?? 0));
      if (wait > 0) return reply({ error: `Just updated. Try again in ${Math.ceil(wait / 1000)} seconds.` }, 429);
      await syncAll(env); await syncSocial(env);
      return reply({ ok: true });
    }
    if (url.pathname === '/api/social' && req.method === 'POST') {
      if (req.headers.get('x-dashboard') !== '1') return reply({ error: 'Not allowed' }, 403);
      const raw = await req.text(); if (raw.length > 3_000_000) return reply({ error: 'That file is too large.' }, 413);
      let body: unknown; try { body = JSON.parse(raw); } catch { return reply({ error: 'That file could not be read.' }, 400); }
      const done = await importFile(env, body);
      return done ? reply(done) : reply({ error: 'That file has no LinkedIn numbers in it.' }, 400);
    }
    if (url.pathname.startsWith('/api/')) return reply({ error: 'Not found' }, 404);
    const res = await env.ASSETS.fetch(req);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
    return out;
  },
  // Social has its own run, so the two together stay under Cloudflare's limit on outside requests per run.
  async scheduled(event, env): Promise<void> { await (event.cron.startsWith('37') ? syncSocial(env) : syncAll(env)); },
} satisfies ExportedHandler<E>;
