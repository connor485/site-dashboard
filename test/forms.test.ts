import { test } from 'node:test';
import assert from 'node:assert/strict';
import forms from '../forms/src/index.ts';
import { report } from '../src/index.ts';
import { environment, fakeD1 } from './fake.ts';
console.log = console.error = () => {};
const good = { name: 'Dana Ruiz', email: 'dana@example.com', company: 'Ruiz Cold Storage', message: 'Two roofs.\nCall me.', details: [['State', 'CO'], ['Bill', '']], seconds: 20 };
const setup = (o: any = {}) => { const sent: any[] = []; return { sent, env: { DB: fakeD1(), NOTIFY_TO: 'me@x.com', NOTIFY_FROM: 'leads@x.com', LIMIT: { limit: async () => ({ success: true }) }, EMAIL: { send: async (m: any) => { sent.push(m); } }, ...o } as any }; };
const post = (env: any, body: unknown, headers = {}, path = '/contact') => forms.fetch(new Request('https://f.test' + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { origin: 'https://solarapro.com', 'content-type': 'application/json', ...headers } }), env);
const rows = (env: any) => env.DB.raw.prepare('SELECT * FROM leads').all();

test('a real message is saved, emailed, and can be answered with Reply', async () => {
  const { env, sent } = setup(); const r = await post(env, good);
  assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), 'https://solarapro.com');
  assert.equal(rows(env)[0].emailed, 1); assert.equal(rows(env)[0].body, 'State: CO\n\nTwo roofs.\nCall me.');
  assert.equal(sent[0].replyTo, 'dana@example.com'); assert.equal(sent[0].subject, 'New Solara Pro lead: Dana Ruiz, Ruiz Cold Storage');
});
test('the lead survives if either email or the database is down, and the visitor is told if both are', async () => {
  const noMail = { EMAIL: { send: async () => { throw new Error('x'); } } }, noDb = { DB: { prepare: () => { throw new Error('x'); } } };
  let s = setup(noMail); assert.equal((await post(s.env, good)).status, 200); assert.equal(rows(s.env)[0].emailed, 0);
  s = setup(noDb); assert.equal((await post(s.env, good)).status, 200); assert.equal(s.sent.length, 1);
  s = setup({ ...noMail, ...noDb }); assert.equal((await post(s.env, good)).status, 502);
});
test('bots get a polite yes and leave nothing behind', async () => {
  for (const b of [{ ...good, website: 'http://spam' }, { ...good, seconds: 1 }, { ...good, seconds: undefined }]) { const { env, sent } = setup(); assert.equal((await post(env, b)).status, 200); assert.equal(rows(env).length + sent.length, 0); }
});
test('other websites, floods, junk and oversized messages are refused', async () => {
  const { env } = setup();
  assert.equal((await post(env, good, { origin: 'https://evil.com' })).status, 404);
  assert.equal((await post(env, good, {}, '/leads')).status, 404);
  assert.equal((await post(env, 'nope')).status, 400); assert.equal((await post(env, 'x'.repeat(13000))).status, 413);
  assert.equal((await post(env, { ...good, email: 'a@b.com, c@d.com' })).status, 400); assert.equal((await post(env, { ...good, message: ' ' })).status, 400);
  assert.equal((await post(setup({ LIMIT: { limit: async () => ({ success: false }) } }).env, good)).status, 429);
  assert.equal(rows(env).length, 0);
});
test('a name cannot smuggle extra email headers', async () => {
  const { env, sent } = setup(); await post(env, { ...good, name: 'A\r\nBcc: all@x.com' });
  assert.ok(!/[\r\n]/.test(sent[0].subject));
});
test('saved messages show on the private dashboard', async () => {
  const { env } = setup(); await post(env, good);
  const r = await report(environment({ DB: env.DB }), 30);
  assert.equal(r.messages[0].name, 'Dana Ruiz'); assert.equal(r.messages[0].site, 'Solara Pro');
});
