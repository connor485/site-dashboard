import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { report, syncAll } from '../src/index.ts';
import { RETRY } from '../src/ga4.ts';
import { SITES } from '../src/sites.ts';
import { AUD, FORTY, environment, install, pass, type World } from './fake.ts';

const forty = SITES.find(s => s.id === 'fortynorth')!, entered = forty.ga4!.measurementId;
forty.ga4!.measurementId = FORTY;
console.log = console.warn = console.error = () => {};
const world = (o: Partial<World> = {}): World => { const w = { visits: () => 10, events: () => ({}), calls: [], ...o }; install(w); return w; };
const get = async (env: any, path: string, token?: string, init: any = {}) => worker.fetch!(new Request('https://d.test' + path, { ...init, headers: { ...(token ? { 'cf-access-jwt-assertion': token } : {}), ...init.headers } }) as any, env, {} as any);

test('nobody gets in without a valid Access pass, on any path', async () => {
  world(); const env = environment();
  for (const p of ['/', '/app.js', '/api/data', '/api/refresh']) assert.equal((await get(env, p)).status, 403);
  const bad = { forged: await pass({}, true), expired: await pass({ exp: 1 }), wrongApp: await pass({ aud: ['x'] }), wrongTeam: await pass({ iss: 'https://evil.cloudflareaccess.com' }), junk: 'a.b.c' };
  for (const [k, t] of Object.entries(bad)) assert.equal((await get(env, '/api/data', t)).status, 403, k);
  assert.equal((await get(env, '/', await pass())).status, 200);
});
test('stays locked until Access details are filled in', async () => {
  world();
  assert.equal((await get(environment({ ACCESS_AUD: '' }), '/', await pass())).status, 403);
  assert.equal((await get(environment({ ACCESS_TEAM_DOMAIN: '' }), '/', await pass({ aud: AUD }))).status, 403);
});
test('totals equal the sum of the daily chart, and today is kept separate', async () => {
  const w = world({ visits: (_p, a) => a === 0 ? 999 : a <= 30 ? 10 : 4 }); const env = environment();
  await syncAll(env); assert.equal(w.keyVerified, true);
  for (const days of [7, 30, 90]) {
    const s = (await report(env, days)).sites[0];
    assert.equal(s.series.length, days); assert.equal(s.before.length, days);
    assert.equal(s.series.reduce((n, d) => n + d.sessions, 0), s.current.sessions, `${days} current`);
    assert.equal(s.before.reduce((n, d) => n + d.sessions, 0), s.previous.sessions, `${days} previous`);
    assert.equal(s.today, 400);
  }
});
test('Pearl Street property is found from its measurement ID, then remembered', async () => {
  const w = world(); const env = environment();
  await syncAll(env);
  const row = env.DB.raw.prepare("SELECT * FROM sync WHERE site='pearlstreet'").get();
  assert.equal(row.property_id, '222'); assert.equal(row.state, 'ok');
  w.calls.length = 0; await syncAll(env);
  assert.ok(!w.calls.some(c => c.includes('analyticsadmin')));
});
test('leads, intent and sales are counted apart and never doubled by later updates', async () => {
  world({ events: (_p, a) => a === 3 ? { generate_lead: 2, booking_opened: 5, purchase: 1 } : a === 40 ? { form_submitted: 4 } : {} }); const env = environment();
  await syncAll(env); await syncAll(env); await syncAll(env);
  const s = (await report(env, 30)).sites[0];
  assert.deepEqual([s.current.leads, s.current.intent, s.current.sales, s.previous.leads], [2, 5, 1, 4]);
});
test('a removed event disappears on the next update', async () => {
  let n = 3; world({ events: (_p, a) => a === 2 && n ? { generate_lead: n } : {} }); const env = environment();
  await syncAll(env); n = 0; await syncAll(env);
  assert.equal((await report(env, 30)).sites[0].current.leads, 0);
});
test('flags a site whose tracking went quiet, but not one that is normally quiet', async () => {
  world({ visits: (p, a) => p === '222' ? (a % 9 === 5 ? 1 : 0) : a <= 2 ? 0 : 12 }); const env = environment();
  await syncAll(env); const r = await report(env, 30);
  assert.equal(r.sites[0].state, 'silent'); assert.equal(r.sites[1].state, 'ok');
});
test('one site failing keeps its old numbers and does not affect the others', async () => {
  let s = 200; world({ status: p => p === '222' ? s : 200 }); const env = environment();
  await syncAll(env); s = 403; await syncAll(env);
  const r = await report(env, 30);
  assert.equal(r.sites[0].state, 'ok'); assert.equal(r.sites[1].state, 'setup'); assert.match(r.sites[1].message, /Viewer/); assert.equal(r.sites[1].current.sessions, 300);
});
test('says so when the hourly update stops', async () => {
  world(); const env = environment(); await syncAll(env);
  env.DB.raw.exec('UPDATE sync SET ok_at = ok_at - 14400000');
  assert.match((await report(env, 30)).sites[0].message, /stopped/);
});
test('missing, broken and rejected keys each explain themselves without leaking', async () => {
  const w = world(); let env = environment({ GA4_SERVICE_ACCOUNT: undefined });
  await syncAll(env); assert.match((await report(env, 30)).sites[0].message, /GA4_SERVICE_ACCOUNT/);
  env = environment({ GA4_SERVICE_ACCOUNT: 'secret-junk' }); await syncAll(env);
  const m = (await report(env, 30)).sites[0].message; assert.match(m, /whole JSON/); assert.ok(!m.includes('secret-junk'));
  w.tokenOk = false; env = environment(); await syncAll(env); assert.match((await report(env, 30)).sites[0].message, /rejected/);
});
test('update button needs the page header and cannot be hammered', async () => {
  world(); const env = environment(), t = await pass();
  assert.equal((await get(env, '/api/refresh', t, { method: 'POST' })).status, 403);
  const go = () => get(env, '/api/refresh', t, { method: 'POST', headers: { 'x-dashboard': '1' } });
  assert.equal((await go()).status, 200); assert.equal((await go()).status, 429);
  assert.equal((await get(env, '/api/data?days=31', t)).status, 400);
});
test('real visits come only from the bot-filtered figures, and add up', async () => {
  world({ visits: (_p, a) => a <= 30 ? 10 : 5 }); const env = environment();
  await syncAll(env); const s = (await report(env, 30)).sites[0];
  assert.deepEqual([s.current.sessions, s.current.real, s.previous.real], [300, 120, 60]);
  assert.equal(s.series.reduce((n, d) => n + d.real, 0), 120); assert.equal(s.today, 4);
});
test('all sites update side by side', async () => {
  world(); const env = environment(); await syncAll(env);
  assert.deepEqual((await report(env, 30)).sites.map(s => s.state), ['ok', 'ok', 'ok', 'ok']);
});
test('the breakdowns keep bots apart and follow the chosen period', async () => {
  world({ visits: () => 100 }); const env = environment(); await syncAll(env);
  const [a, b] = [(await report(env, 7)).sites[0], (await report(env, 30)).sites[0]];
  assert.deepEqual(b.mix!.city.find(c => c.name === 'Boardman'), { name: 'Boardman', all: 720, real: 0 });
  assert.equal(b.mix!.source[0].real, b.sources[0].value); assert.ok(a.mix!.source[0].all < b.mix!.source[0].all);
  assert.equal(b.hours!.length, 168);
});
test('only links Connor tagged show up as tagged links', async () => {
  world({ visits: () => 100 }); const env = environment(); await syncAll(env);
  assert.deepEqual((await report(env, 30)).sites[0].tagged[0], { name: 'linkedin / social|battery-post', all: 360, real: 144 });
  assert.ok(!(await report(env, 30)).sites[0].tagged.some(t => t.name.includes('(')));
});
test('Google gets one batch at a time, and a brief refusal is retried', async () => {
  RETRY.waits = [1, 1]; let left = 2, now = 0, most = 0;
  world({ status: p => p === '222' && left-- > 0 ? 429 : 200 }); const env = environment(), real = globalThis.fetch;
  globalThis.fetch = (async (i: any, o: any) => { const mine = String(i).includes('properties/222:'); if (mine) most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 1)); const r = await real(i, o); if (mine) now--; return r; }) as any;
  await syncAll(env);
  assert.equal(most, 1); assert.ok((await report(env, 30)).sites.every(s => s.state === 'ok'));
});
test('a missed hour stays quiet, three hours behind does not, and the reason is kept', async () => {
  RETRY.waits = [1, 1]; let s = 200; world({ status: p => p === '222' ? s : 200 }); const env = environment();
  await syncAll(env); s = 429; await syncAll(env);
  assert.ok((await report(env, 30)).sites.every(x => x.state === 'ok'));
  const later = (await report(env, 30, Date.now() + 4 * 36e5)).sites.filter(x => /limiting/.test(x.message));
  assert.equal(later.length, 1); assert.equal(later[0].state, 'error');
  assert.match((env.DB as any).raw.prepare('SELECT detail FROM sync_errors').get().detail, /^429 /);
});
test('every real-visit question to Google leaves out Broomfield, except for Forty North', async () => {
  world(); const real = globalThis.fetch, asked: Record<string, boolean[]> = {};
  globalThis.fetch = (async (i: any, o: any) => { const id = /properties\/(\d+):/.exec(String(i))?.[1]; if (id) for (const r of JSON.parse(o.body).requests) if (r.dimensionFilter?.andGroup) (asked[id] ??= []).push(JSON.stringify(r.dimensionFilter).includes('"Broomfield"')); return real(i, o); }) as any;
  await syncAll(environment());
  assert.equal(Object.keys(asked).length, 4);
  for (const [id, out] of Object.entries(asked)) assert.ok(out.length && out.every(x => x === (id !== '333')), id);
});
test('Forty North waits for its measurement ID without disturbing the other sites', async () => {
  assert.match(entered, /^$|^G-[A-Z0-9]{8,12}$/);
  forty.ga4!.measurementId = '';
  try {
    world(); const env = environment(); await syncAll(env); const r = await report(env, 30);
    assert.deepEqual(r.sites.map(s => s.state), ['ok', 'ok', 'ok', 'setup']); assert.match(r.sites[3].message, /measurement ID/);
  } finally { forty.ga4!.measurementId = FORTY; }
});
test('steps on the site are shown apart from contact and leads', async () => {
  world({ events: (p, a) => p === '333' && a === 2 ? { estimate_started: 9, estimate_viewed: 6, estimate_by_hand: 1, generate_lead: 2 } : {} }); const env = environment();
  await syncAll(env); const r = await report(env, 30), s = r.sites[3];
  assert.deepEqual(s.steps, [{ label: 'Entered an address', value: 9 }, { label: 'Saw a price', value: 6 }]);
  assert.deepEqual([s.current.leads, s.current.intent, s.current.sales], [2, 0, 0]); assert.deepEqual(r.sites[0].steps, []);
});
