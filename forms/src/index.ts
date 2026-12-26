// POST /contact from a listed site: check it, save it, email it.
type Env = {
  DB: D1Database; NOTIFY_TO: string; NOTIFY_FROM: string;
  LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> };
  EMAIL: { send(m: { to: string; from: { email: string; name: string }; replyTo: string; subject: string; text: string }): Promise<unknown> };
};
const SITES: Record<string, { id: string; name: string }> = {
  'https://solarapro.com': { id: 'solarapro', name: 'Solara Pro' },
  'https://www.solarapro.com': { id: 'solarapro', name: 'Solara Pro' },
};
const MAX = 12_000;
const line = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);

export function read(d: any): { error: string } | { name: string; email: string; company: string; body: string } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { error: 'Please send the form again.' };
  const name = line(d.name, 200), email = line(d.email, 254), company = line(d.company, 200);
  const message = (typeof d.message === 'string' ? d.message : '').replace(/\r\n/g, '\n').trim().slice(0, 5000);
  if (!name) return { error: 'Add your name, then send again.' };
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) return { error: 'Add a valid email address, then send again.' };
  if (!message) return { error: 'Add a short message, then send again.' };
  const details = (Array.isArray(d.details) ? d.details : []).slice(0, 12)
    .map((x: unknown) => Array.isArray(x) ? [line(x[0], 80), line(x[1], 300)] : ['', '']).filter((x: string[]) => x[0] && x[1]).map((x: string[]) => `${x[0]}: ${x[1]}`);
  return { name, email, company, body: [...details, ...(details.length ? [''] : []), message].join('\n') };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('origin') ?? '', site = SITES[origin];
    if (!site) return new Response('Not found', { status: 404 });
    const cors = { 'access-control-allow-origin': origin, vary: 'origin' };
    const say = (status: number, body: object) => Response.json(body, { status, headers: { ...cors, 'cache-control': 'no-store' } });
    if (new URL(req.url).pathname !== '/contact') return say(404, { error: 'Not found' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    if (req.method !== 'POST' || !(req.headers.get('content-type') ?? '').startsWith('application/json')) return say(405, { error: 'Please send the form again.' });
    if (!(await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success) return say(429, { error: 'That was a lot of messages at once. Wait a minute, then send again.' });
    if (Number(req.headers.get('content-length') ?? 0) > MAX) return say(413, { error: 'That message is too long.' });
    const raw = await req.text();
    if (raw.length > MAX) return say(413, { error: 'That message is too long.' });
    let d: any; try { d = JSON.parse(raw); } catch { return say(400, { error: 'Please send the form again.' }); }
    // A filled hidden field, or a form finished in under 3 seconds, is a bot. Answer as if it worked and keep nothing.
    if (line(d?.website, 100) || !(Number(d?.seconds) >= 3)) return say(200, { ok: true });
    const v = read(d);
    if ('error' in v) return say(400, v);

    const id = crypto.randomUUID();
    let saved = false, emailed = false;
    try {
      await env.DB.prepare('INSERT INTO leads (id, site, created_at, name, email, company, body) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, site.id, Date.now(), v.name, v.email, v.company, v.body).run();
      saved = true;
    } catch (e) { console.error(JSON.stringify({ event: 'lead_save_failed', id, error: String(e) })); }
    try {
      await env.EMAIL.send({ to: env.NOTIFY_TO, from: { email: env.NOTIFY_FROM, name: `${site.name} website` }, replyTo: v.email,
        subject: `New ${site.name} lead: ${v.name}${v.company ? `, ${v.company}` : ''}`,
        text: `Name: ${v.name}\nEmail: ${v.email}\nCompany: ${v.company || 'not given'}\n${v.body}\n\nReply to this email to answer ${v.name} directly.` });
      emailed = true;
      if (saved) await env.DB.prepare('UPDATE leads SET emailed = 1 WHERE id = ?').bind(id).run();
    } catch (e) { console.error(JSON.stringify({ event: 'lead_email_failed', id, error: String(e) })); }
    console.log(JSON.stringify({ event: 'lead', id, site: site.id, saved, emailed }));
    return saved || emailed ? say(200, { ok: true }) : say(502, { error: 'The message did not go through.' });
  },
};
