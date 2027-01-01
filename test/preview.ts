// Runs the real Worker against made-up numbers: npm run preview, then open http://localhost:8788
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { SITES } from '../src/sites.ts';
import worker, { syncAll } from '../src/index.ts';
import { syncSocial } from '../src/social.ts';
import { FORTY, environment, install, installMeta, pass } from './fake.ts';
const noise = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
if (!process.argv.includes('--as-is')) SITES.find(s => s.id === 'fortynorth')!.ga4!.measurementId = FORTY; // --as-is shows the real entry
const empty = process.argv.includes('--empty');
install({ calls: [],
  visits: (p, a) => p === '222' ? (a > 12 ? 0 : Math.round(4 + 11 * noise(a + 7) + (a < 5 ? 6 : 0))) : Math.max(0, Math.round(3 + 11 * noise(a) * noise(a * 3 + 1) + 7 * Math.exp(-((a - 9) ** 2) / 14) + 9 * Math.exp(-((a - 21) ** 2) / 6))),
  events: (p, a) => p === '333' ? ({ 3: { estimate_started: 5, estimate_viewed: 4, generate_lead: 1 }, 6: { estimate_started: 7, estimate_viewed: 3, estimate_by_hand: 1 } } as any)[a] ?? {} : p === '222' ? ({ 2: { generate_lead: 1 }, 5: { generate_lead: 2, begin_checkout: 1 }, 9: { generate_lead: 1 } } as any)[a] ?? {} : ({ 4: { booking_opened: 2 }, 8: { form_submitted: 1, booking_opened: 1 }, 20: { form_submitted: 1, contact_started: 3 }, 41: { form_submitted: 1 } } as any)[a] ?? {} });
const types: Record<string, string> = { html: 'text/html', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2' };
const env = environment({ ...(empty ? { GA4_SERVICE_ACCOUNT: undefined } : {}), ASSETS: { fetch: async (r: Request) => {
  const p = new URL(r.url).pathname, f = p === '/' ? '/index.html' : p;
  try { return new Response(await readFile(new URL('../public' + f, import.meta.url)), { headers: { 'content-type': types[f.split('.').pop()!] } }); } catch { return new Response('', { status: 404 }); }
} } });
await syncAll(env);
if (!process.argv.includes('--no-meta')) { installMeta(); env.META_TOKEN = 'k'; env.META_TOKEN_FORTYNORTH = 'fk'; for (let i = 0; i < 3; i++) await syncSocial(env); }
env.DB.raw.prepare('INSERT INTO leads VALUES (?,?,?,?,?,?,?,?)').run('1', 'solarapro', Date.now() - 7e6, 'Sample Person', 'sample@example.com', 'Sample Cold Storage', 'State or region: Colorado\n\nTwo warehouse roofs, about 60,000 square feet each.', 1);
createServer(async (q, s) => {
  const chunks: Buffer[] = []; for await (const c of q) chunks.push(c as Buffer);
  const r = await worker.fetch!(new Request('http://localhost:8788' + q.url, { method: q.method, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}), headers: { 'cf-access-jwt-assertion': await pass(), 'x-dashboard': String(q.headers['x-dashboard'] ?? '') } }) as any, env, {} as any);
  s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(8788, () => console.log('ready'));
