// Facebook and Instagram from Meta's Graph API, LinkedIn from uploaded export files. All of it lands in the same three tables.
import { SyncError, type Snapshot } from './ga4.ts';
import { META_PAGES, SITES, SOCIAL } from './sites.ts';

type E = { DB: D1Database; META_TOKEN?: string; META_TOKEN_FORTYNORTH?: string };
type Daily = { date: string; metric: string; value: number };
type Post = { id: string; date: string; text: string; url: string; views: number | null; engagements: number | null };
// followers is a running level; everything else is counted per day.
export const METRICS = ['followers', 'new_followers', 'views', 'reach', 'engagements', 'clicks', 'visits'];
const META_ZONE = 'America/Los_Angeles'; // Meta closes its days at midnight Pacific
const dayIn = (at: number, zone = META_ZONE) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
const add = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function graph(token: string, path: string): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/v25.0/${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (res.ok) return res.json();
  const text = (await res.text()).replace(/\s+/g, ' ').slice(0, 1000), code = Number(/"code":\s*(\d+)/.exec(text)?.[1]);
  if (code === 190) throw new SyncError('setup', 'Meta no longer accepts the key. Make a new one and replace META_TOKEN in Cloudflare.', text);
  if (code === 10 || code === 3 || (code >= 200 && code < 300)) throw new SyncError('setup', 'The Meta key is missing a permission it needs. Make a new key with every permission ticked.', text);
  throw new SyncError('error', 'Meta did not send data. The dashboard keeps trying every few hours.', `${res.status} ${text}`);
}
// Extra figures Meta may refuse for small accounts. Without them the rest still works.
async function maybe<T>(ask: Promise<T>, missing: string[], name: string): Promise<T | null> {
  try { return await ask; } catch (e) {
    if (e instanceof SyncError && /no longer accepts/.test(e.message)) throw e;
    console.warn(JSON.stringify({ event: 'meta_skipped', name, detail: e instanceof SyncError ? e.detail : String(e) })); missing.push(name); return null;
  }
}
const series = (r: any, metric: string): Daily[] => (r?.data?.[0]?.values ?? []).filter((v: any) => typeof v.value === 'number').map((v: any) => ({ date: dayIn(Date.parse(v.end_time) - 1000), metric, value: v.value }));
const sum = (...n: unknown[]) => n.reduce((a: number, b) => a + (Number(b) || 0), 0);

async function save(env: E, account: string, daily: Daily[], posts: Post[], note = '', now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare("INSERT OR REPLACE INTO social_daily (account, date, metric, value) SELECT ?1, value->>'date', value->>'metric', value->>'value' FROM json_each(?2)").bind(account, JSON.stringify(daily)),
    // A file may hold only views or only reactions for a post, so a blank never wipes out a number.
    env.DB.prepare("INSERT INTO social_posts (account, id, date, text, url, views, engagements) SELECT ?1, value->>'id', value->>'date', value->>'text', value->>'url', value->>'views', value->>'engagements' FROM json_each(?2) WHERE true ON CONFLICT (account, id) DO UPDATE SET date = excluded.date, text = CASE WHEN excluded.text = '' THEN text ELSE excluded.text END, url = excluded.url, views = coalesce(excluded.views, views), engagements = coalesce(excluded.engagements, engagements)").bind(account, JSON.stringify(posts)),
    env.DB.prepare("INSERT OR REPLACE INTO social_sync (account, state, message, tried_at, ok_at, note) VALUES (?, 'ok', '', ?, ?, ?)").bind(account, now, now, note),
  ]);
}
async function fail(env: E, account: string, e: unknown) {
  const known = e instanceof SyncError, detail = known ? e.detail || e.message : String(e);
  console.error(JSON.stringify({ event: 'social', account, error: detail }));
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sync_errors (site, at, detail) VALUES (?, ?, ?)').bind(account, Date.now(), detail),
    env.DB.prepare('INSERT INTO social_sync (account, state, message, tried_at) VALUES (?, ?, ?, ?) ON CONFLICT (account) DO UPDATE SET state = excluded.state, message = excluded.message, tried_at = excluded.tried_at')
      .bind(account, known ? e.state : 'error', known ? e.message : 'The last update failed. The dashboard keeps trying every few hours.', Date.now()),
  ]);
}

async function facebook(env: E, account: string, page: any) {
  const today = dayIn(Date.now()), token = page.access_token, missing: string[] = [], daily: Daily[] = [{ date: today, metric: 'followers', value: sum(page.followers_count ?? page.fan_count) }];
  const range = `period=day&since=${add(today, -89)}&until=${add(today, 1)}`;
  for (const [ask, metric] of [['page_media_view', 'views'], ['page_total_media_view_unique', 'reach'], ['page_post_engagements', 'engagements'], ['page_views_total', 'visits']])
    daily.push(...series(await maybe(graph(token, `${page.id}/insights?metric=${ask}&${range}`), missing, metric), metric));
  const fields = 'id,message,created_time,permalink_url,shares,reactions.limit(0).summary(total_count),comments.limit(0).summary(total_count)';
  const posts = await maybe(graph(token, `${page.id}/posts?limit=50&fields=${fields},insights.metric(post_media_view)`), missing, 'post views') ?? await graph(token, `${page.id}/posts?limit=50&fields=${fields}`);
  // Under 100 likes Meta answers with an empty list rather than an error.
  await save(env, account, daily, (posts.data ?? []).map((p: any) => ({ id: p.id, date: dayIn(Date.parse(p.created_time)), text: String(p.message ?? '').slice(0, 300), url: p.permalink_url ?? '',
    views: p.insights?.data?.[0]?.values?.[0]?.value ?? null, engagements: sum(p.reactions?.summary?.total_count, p.comments?.summary?.total_count, p.shares?.count) })),
    daily.some(d => d.metric === 'views') ? '' : 'Facebook shares page views and reach only once a page has 100 likes.');
}
async function instagram(env: E, account: string, ig: any, token: string) {
  const today = dayIn(Date.now()), missing: string[] = [], daily: Daily[] = [{ date: today, metric: 'followers', value: sum(ig.followers_count) }];
  daily.push(...series(await maybe(graph(token, `${ig.id}/insights?metric=reach&period=day&metric_type=time_series&since=${add(today, -28)}&until=${today}`), missing, 'reach'), 'reach'));
  // These come one day per question, so each run does the last two days plus a few older gaps.
  const have = new Set((await env.DB.prepare("SELECT date FROM social_daily WHERE account = ? AND metric = 'views'").bind(account).all<{ date: string }>()).results.map(r => r.date));
  const want = Array.from({ length: 30 }, (_, i) => add(today, -i)).filter((d, i) => i < 2 || !have.has(d)).slice(0, 10);
  for (const d of want) {
    const r = await maybe(graph(token, `${ig.id}/insights?metric=views,total_interactions,profile_links_taps&period=day&metric_type=total_value&since=${d}&until=${add(d, 1)}`), missing, 'views');
    if (!r) break;
    for (const [ask, metric] of [['views', 'views'], ['total_interactions', 'engagements'], ['profile_links_taps', 'clicks']]) daily.push({ date: d, metric, value: sum(r.data?.find((x: any) => x.name === ask)?.total_value?.value) });
  }
  const fields = 'id,caption,timestamp,permalink,like_count,comments_count';
  const posts = await maybe(graph(token, `${ig.id}/media?limit=50&fields=${fields},insights.metric(views,saved,shares)`), missing, 'post views') ?? await graph(token, `${ig.id}/media?limit=50&fields=${fields}`);
  await save(env, account, daily, (posts.data ?? []).map((p: any) => { const n = (k: string) => p.insights?.data?.find((x: any) => x.name === k)?.values?.[0]?.value; return { id: p.id, date: dayIn(Date.parse(p.timestamp)), text: String(p.caption ?? '').slice(0, 300), url: p.permalink ?? '', views: n('views') ?? null, engagements: sum(p.like_count, p.comments_count, n('saved'), n('shares')) }; }),
    missing.includes('views') ? 'Instagram did not share daily views for this account yet.' : '');
}

export async function syncSocial(env: E): Promise<void> {
  for (const of of META_PAGES) {
    const key = env[of.key]?.trim(); if (!key) continue;
    const failed = (account: string, e: unknown) => fail(env, account, e instanceof SyncError ? new SyncError(e.state, e.message.replace('META_TOKEN', of.key), e.detail) : e);
    let page: any;
    try {
      const pages = (await graph(key, 'me/accounts?limit=100&fields=id,name,followers_count,fan_count,access_token,instagram_business_account{id,username,followers_count}')).data ?? [];
      // A lone page is used whatever it is called, unless it is another business's page.
      page = pages.find((p: any) => of.match.test(p.name)) ?? (pages.length === 1 && !META_PAGES.some(o => o !== of && o.match.test(pages[0].name)) ? pages[0] : undefined);
      if (!page) throw new SyncError('setup', pages.length ? `The Meta key cannot see the ${of.name} page. Assign the page to the system user.` : `The Meta key cannot see any Facebook page. Assign the ${of.name} page to the system user, then make a new key.`);
    } catch (e) { await failed(of.facebook, e); await failed(of.instagram, e); continue; }
    try { await facebook(env, of.facebook, page); } catch (e) { await failed(of.facebook, e); }
    try {
      if (!page.instagram_business_account) throw new SyncError('setup', 'Instagram is not linked to the Facebook page, or is still a personal account. Switch it to a business account and link it.');
      await instagram(env, of.instagram, page.instagram_business_account, page.access_token);
    } catch (e) { await failed(of.instagram, e); }
  }
}

// Rows read from a LinkedIn export in the browser. Checked again here, because nothing from a file is trusted.
export async function importFile(env: E, body: any): Promise<{ days: number; posts: number } | null> {
  const account = SOCIAL.find(a => a.id === body?.account && a.how === 'upload');
  if (!account || !Array.isArray(body.daily) || !Array.isArray(body.posts) || body.daily.length > 20_000 || body.posts.length > 2_000) return null;
  const date = (d: unknown) => typeof d === 'string' && /^20\d\d-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d)), num = (n: unknown) => typeof n === 'number' && isFinite(n) && n >= 0 && n < 1e10;
  const daily = body.daily.filter((d: any) => date(d?.date) && METRICS.includes(d.metric) && num(d.value)).map((d: any) => ({ date: d.date, metric: d.metric, value: d.value }));
  const posts = body.posts.filter((p: any) => date(p?.date) && typeof p.url === 'string' && /^https:\/\/([a-z]+\.)?linkedin\.com\//.test(p.url)).map((p: any) => ({ id: p.url.slice(0, 400), date: p.date, text: String(p.text ?? '').slice(0, 300), url: p.url.slice(0, 400), views: num(p.views) ? p.views : null, engagements: num(p.engagements) ? p.engagements : null }));
  if (!daily.length && !posts.length) return null;
  await save(env, account.id, daily, posts);
  return { days: new Set(daily.map((d: Daily) => d.date)).size, posts: posts.length };
}

export async function socialReport(env: E, days: number, now = Date.now()) {
  const last = add(dayIn(now, 'America/Denver'), -1), first = add(last, 1 - days), before = add(first, -days);
  const [daily, posts, sync, snaps] = await Promise.all([
    env.DB.prepare('SELECT * FROM social_daily WHERE date >= ?').bind(before).all<Daily & { account: string }>(),
    env.DB.prepare('SELECT * FROM social_posts WHERE date >= ? ORDER BY coalesce(engagements, 0) DESC, coalesce(views, 0) DESC').bind(first).all<Post & { account: string }>(),
    env.DB.prepare('SELECT * FROM social_sync').all<{ account: string; state: string; message: string; ok_at: number | null; note: string }>(),
    env.DB.prepare('SELECT site, json FROM snapshot WHERE days = ?').bind(days).all<{ site: string; json: string }>(),
  ]);
  return SOCIAL.map(({ sends, ...a }) => {
    const rows = daily.results.filter(r => r.account === a.id), s = sync.results.find(r => r.account === a.id), site = SITES.find(x => x.id === a.site)!;
    const total = (metric: string, from: string, to: string) => { const m = rows.filter(r => r.metric === metric && r.date >= from && r.date <= to); return m.length ? m.reduce((n, r) => n + r.value, 0) : null; };
    const level = (to: string) => rows.filter(r => r.metric === 'followers' && r.date <= to).sort((x, y) => y.date.localeCompare(x.date))[0]?.value ?? null;
    const sums = (from: string, to: string) => Object.fromEntries(METRICS.slice(1).map(m => [m, total(m, from, to)]));
    const mix = (JSON.parse(snaps.results.find(x => x.site === a.site)?.json ?? 'null') as Snapshot | null)?.mix?.source.filter(x => sends.test(x.name)) ?? [];
    const through = rows.filter(r => r.metric !== 'followers').map(r => r.date).sort().at(-1) ?? null, late = a.how === 'meta' && s?.ok_at != null && now - s.ok_at > 12 * 36e5;
    return {
      ...a, siteName: site.name, color: site.color, note: s?.note ?? '', updatedAt: s?.ok_at ?? null, through, hasData: rows.length > 0 || posts.results.some(p => p.account === a.id),
      state: !s ? 'waiting' : s.state === 'error' && s.ok_at && !late ? 'ok' : s.state, message: s?.message ?? '',
      followers: level(dayIn(now)), gained: level(first) != null && level(dayIn(now)) != null ? level(dayIn(now))! - level(first)! : total('new_followers', first, last),
      current: sums(first, last), previous: sums(before, add(first, -1)),
      series: Array.from({ length: days }, (_, i) => { const d = add(first, i); return { date: d, views: total('views', d, d), engagements: total('engagements', d, d) }; }),
      posts: posts.results.filter(p => p.account === a.id).slice(0, 5).map(({ account: _, ...p }) => p),
      visits: { real: mix.reduce((n, x) => n + x.real, 0), all: mix.reduce((n, x) => n + x.all, 0) },
    };
  });
}
