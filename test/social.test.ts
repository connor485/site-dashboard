import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import worker, { report, syncAll } from '../src/index.ts';
import { syncSocial } from '../src/social.ts';
// @ts-ignore plain browser module
import { readLinkedIn } from '../public/linkedin.js';
import { environment, install, installMeta, pass } from './fake.ts';
console.log = console.warn = console.error = () => {};
const site = () => install({ visits: () => 10, events: () => ({}), calls: [] });
const of = async (env: any, id: string) => (await report(env, 30)).social.find(a => a.id === id)!;

test('Facebook and Instagram fill in from one key, and a second run does not double anything', async () => {
  site(); installMeta(); const env = environment({ META_TOKEN: 'k' }); await syncSocial(env); const one = await of(env, 'ps-instagram'); await syncSocial(env);
  const f = await of(env, 'ps-facebook'), i = await of(env, 'ps-instagram');
  assert.equal(f.followers, 41); assert.ok(f.current.views! > 0 && f.previous.views! > 0); assert.equal(f.posts[0].engagements, 9); assert.equal(f.posts[0].views, 140);
  assert.equal(i.followers, 63); assert.equal(i.posts[0].engagements, 14); assert.ok(i.current.views! > one.current.views!); // older days fill in over a few runs
  assert.equal(i.current.views! % 20, 0);
});
test('a page under 100 likes still shows followers and posts, and says why the rest is missing', async () => {
  site(); installMeta({ small: true }); const env = environment({ META_TOKEN: 'k' }); await syncSocial(env); const f = await of(env, 'ps-facebook');
  assert.equal(f.state, 'ok'); assert.equal(f.followers, 41); assert.equal(f.current.views, null); assert.match(f.note, /100 likes/); assert.equal(f.posts[0].engagements, 9);
});
test('each Meta setup problem says what to do, and never touches the website numbers', async () => {
  for (const [o, want] of [[{ bad: 190 }, /new one/], [{ bad: 200 }, /permission/], [{ pages: [] }, /Assign/]] as any) {
    site(); installMeta(o); const env = environment({ META_TOKEN: 'k' }); await syncAll(env); await syncSocial(env);
    const f = await of(env, 'ps-facebook'); assert.equal(f.state, 'setup'); assert.match(f.message, want); assert.equal((await report(env, 30)).sites[0].state, 'ok');
  }
  site(); installMeta({ noInsta: true }); const env = environment({ META_TOKEN: 'k' }); await syncSocial(env);
  assert.equal((await of(env, 'ps-facebook')).state, 'ok'); assert.match((await of(env, 'ps-instagram')).message, /business account/);
});
test('each business is read with its own key and never with the other one', async () => {
  site(); installMeta(); const env = environment({ META_TOKEN: 'k', META_TOKEN_FORTYNORTH: 'fk' }); await syncSocial(env);
  assert.deepEqual(await Promise.all(['ps-facebook', 'ps-instagram', 'fn-facebook', 'fn-instagram'].map(async id => (await of(env, id)).followers)), [41, 63, 7, 3]);
  site(); installMeta(); const one = environment({ META_TOKEN: 'k' }); await syncSocial(one); // before the new key exists
  assert.equal((await of(one, 'ps-facebook')).followers, 41); assert.equal((await of(one, 'fn-facebook')).state, 'waiting'); assert.equal((await of(one, 'fn-facebook')).hasData, false);
});
test('a problem with one key names that key and leaves the other business alone', async () => {
  site(); installMeta({ bad: 190 }); const env = environment({ META_TOKEN: 'k', META_TOKEN_FORTYNORTH: 'fk' }); await syncSocial(env);
  assert.match((await of(env, 'ps-facebook')).message, /replace META_TOKEN in/); assert.equal((await of(env, 'fn-facebook')).followers, 7);
  const pearl = [{ id: 'P', name: 'Pearl Street Web Company', followers_count: 41, access_token: 'pt' }];
  site(); installMeta({ forty: pearl }); const mixed = environment({ META_TOKEN: 'k', META_TOKEN_FORTYNORTH: 'fk' }); await syncSocial(mixed);
  const f = await of(mixed, 'fn-facebook'); assert.equal(f.hasData, false); assert.match(f.message, /cannot see the Forty North page/);
  site(); installMeta({ bad: 190 }); const swapped = environment({ META_TOKEN_FORTYNORTH: 'k' }); await syncSocial(swapped);
  assert.match((await of(swapped, 'fn-facebook')).message, /replace META_TOKEN_FORTYNORTH in/);
});
test('without a key nothing is asked of Meta', async () => { site(); const asked = installMeta(); await syncSocial(environment()); assert.equal(asked.length, 0); });

const profile = { DISCOVERY: [['Overall Performance', '12/1/2026 - 12/30/2026'], ['Impressions', 900]], ENGAGEMENT: [['Date', 'Impressions', 'Engagements'], ['12/29/2026', 40, 3], ['12/30/2026', '1,060', 5]],
  'TOP POSTS': [['Maximum of 50 posts available to include in this list'], [], ['Post URL', 'Post publish date', 'Engagements', null, 'Post URL', 'Post publish date', 'Impressions'], ['https://www.linkedin.com/feed/update/urn:li:activity:1', '12/20/2026', 8, null, 'https://www.linkedin.com/feed/update/urn:li:activity:1', '12/20/2026', 700]],
  FOLLOWERS: [['Total followers on 12/30/2026:', 1840], [], ['Date', 'New followers'], ['12/30/2026', 2]] };
const company = { Metrics: [['Note about the data'], ['Date', 'Impressions (organic)', 'Impressions (sponsored)', 'Impressions (total)', 'Unique impressions (organic)', 'Clicks (total)', 'Reactions (total)', 'Comments (total)', 'Reposts (total)', 'Engagement rate (total)'], ['12/29/2026', 30, 5, 35, 22, 4, 2, 1, 1, .1]],
  'All posts': [['Note'], ['Post title', 'Post link', 'Post type', 'Created date', 'Impressions', 'Clicks', 'Likes', 'Comments', 'Reposts'], ['Battery payback', 'https://www.linkedin.com/feed/update/urn:li:share:9', 'Organic', '12/22/2026', 120, 6, 4, 1, 0]] };
test('reads a profile export: days, follower total, and both post lists joined', () => {
  const r = readLinkedIn(profile), g = (d: string, m: string) => r.daily.find((x: any) => x.date === d && x.metric === m)?.value;
  assert.equal(g('2026-12-30', 'views'), 1060); assert.equal(g('2026-12-29', 'engagements'), 3); assert.equal(g('2026-12-30', 'followers'), 1840); assert.equal(g('2026-12-30', 'new_followers'), 2);
  assert.deepEqual(r.posts.map((p: any) => [p.date, p.engagements, p.views]), [['2026-12-20', 8, 700]]);
});
test('reads company page exports from a real .xls file', () => {
  const X = createRequire(import.meta.url)('xlsx'), book = X.utils.book_new();
  for (const [n, rows] of Object.entries(company)) X.utils.book_append_sheet(book, X.utils.aoa_to_sheet(rows), n);
  const back = X.read(X.write(book, { type: 'array', bookType: 'biff8' }), { type: 'array' });
  const r = readLinkedIn(Object.fromEntries(back.SheetNames.map((n: string) => [n, X.utils.sheet_to_json(back.Sheets[n], { header: 1, raw: true, defval: null })])));
  assert.deepEqual(Object.fromEntries(r.daily.map((d: any) => [d.metric, d.value])), { views: 35, reach: 22, clicks: 4, engagements: 4 });
  assert.deepEqual(r.posts[0], { url: 'https://www.linkedin.com/feed/update/urn:li:share:9', date: '2026-12-22', text: 'Battery payback', views: 120, engagements: 5 });
  assert.deepEqual(readLinkedIn({ V: [['Date', 'Total page views (total)', 'Total unique visitors (total)'], ['12/29/2026', 7, 3]] }).daily, [{ date: '2026-12-29', metric: 'visits', value: 7 }]);
});
test('uploads need the dashboard page, go only to LinkedIn accounts, and drop anything odd', async () => {
  site(); const env = environment(), send = async (b: any, h: any = { 'x-dashboard': '1' }) => worker.fetch!(new Request('https://d.test/api/social', { method: 'POST', body: JSON.stringify(b), headers: { 'cf-access-jwt-assertion': await pass(), ...h } }) as any, env, {} as any);
  const good = { account: 'ch-linkedin', ...readLinkedIn(profile) };
  assert.equal((await send(good, {})).status, 403); assert.equal((await send({ ...good, account: 'ps-facebook' })).status, 400); assert.equal((await send({ ...good, daily: [], posts: [] })).status, 400);
  const r = await send({ ...good, posts: [...good.posts, { url: 'javascript:alert(1)', date: '2026-12-20' }], daily: [...good.daily, { date: 'x', metric: 'views', value: 1 }, { date: '2026-12-01', metric: 'views', value: -4 }] });
  assert.deepEqual(await r.json(), { days: 2, posts: 1 });
  await send({ account: 'ch-linkedin', daily: [], posts: [{ ...good.posts[0], views: null, engagements: 9 }] });
  const row = env.DB.raw.prepare('SELECT views, engagements FROM social_posts').get() as any; assert.deepEqual([row.views, row.engagements], [700, 9]);
});
