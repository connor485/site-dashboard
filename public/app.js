const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Number(n).toLocaleString('en-US');
const day = (d, o = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const plural = (n, one, many = one + 's') => `${fmt(n)}\u00a0${n === 1 ? one : many}`;
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const ui = { days: +store.get('days', 30), scale: store.get('scale', 'shared'), site: store.get('site', ''), data: null };
if (![7, 30, 90].includes(ui.days)) ui.days = 30;

function change(now, was) {
  if (!was) return now ? 'none before' : '';
  if (was < 10) return `was ${fmt(was)}`;
  const p = Math.round((now - was) / was * 100);
  return p === 0 ? 'no change' : `<span class="${p > 0 ? 'up' : 'down'}">${p > 0 ? 'up' : 'down'} ${fmt(Math.abs(p))}%</span>`;
}

function headline() {
  const live = ui.data.sites.filter(s => s.hasData), sum = (k, f) => live.reduce((n, s) => n + s[k][f], 0);
  if (!live.length) {
    $('#headline').textContent = 'Your sites will show up here';
    $('#sub').textContent = 'Nothing has loaded yet. The list below says what each site is waiting for.';
    return;
  }
  const visits = sum('current', 'real'), was = sum('previous', 'real'), all = sum('current', 'sessions'), leads = sum('current', 'leads'), intent = sum('current', 'intent');
  $('#headline').innerHTML = `<b>${fmt(visits)}</b>${visits === 1 ? 'real visit' : 'real visits'} and ${plural(leads, 'lead')} across ${plural(live.length, 'site')}`;
  if (!ui.shown) countUp($('#headline b'), visits);
  const p = was ? Math.round((visits - was) / was * 100) : null;
  const trend = p === null ? '' : p === 0 ? 'Real visits are level with' : `Real visits are ${p > 0 ? 'up' : 'down'} ${fmt(Math.abs(p))}% on`;
  const at = Math.max(...live.map(s => s.updatedAt));
  $('#sub').textContent = [all > visits && `Another ${plural(all - visits, 'visit')} looked like bots or left within seconds.`, trend && `${trend} the ${ui.days} days before.`, intent && `Visitors started contact or checkout ${plural(intent, 'time')}.`,
    `Full days through ${day(live[0].series.at(-1).date)}, plus ${plural(sum('todayBox', 'n'), 'real visit')} so far today.`,
    `Updated ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`].filter(Boolean).join(' ');
}

function countUp(el, to) {
  if (still || to < 2) return;
  const t0 = performance.now(), step = t => { const k = Math.min(1, Math.max(0, t - t0 - 500) / 1400); el.textContent = fmt(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
  el.textContent = '0'; requestAnimationFrame(step);
}

// The hologram lives in scene.js. These are the words that float on it.
let scene = null, hovered = null;
function labels() {
  const sites = ui.data.sites, box = $('#labels'), d = sites[0].series;
  box.innerHTML = `<div class="count"><b></b><span></span></div><div class="date">${day(d[0].date)}</div><div class="date">${day(d.at(-1).date)}</div>${sites.map(s => `<div class="site ${s.id === ui.site ? 'on' : ''}">${esc(s.name)}</div>`).join('')}`;
  count();
}
function count() {
  const s = ui.data.sites.find(x => x.id === (hovered?.id ?? ui.site)), el = $('#labels .count'); if (!el || !s) return;
  const n = hovered ? s.series[hovered.i].real : s.current.real;
  el.children[0].textContent = s.hasData ? fmt(n) : ''; el.children[1].textContent = !s.hasData ? 'No data yet' : hovered ? day(s.series[hovered.i].date) : `in ${ui.days} days`;
}
function place(p) {
  const el = $('#labels').children; if (!el.length) return;
  const put = (e, [x, y], ax = '-50%') => { if (e) e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(${ax},-50%)`; };
  put(el[0], p.core); put(el[1], p.first, '-100%'); put(el[2], p.last, '0%'); p.sites.forEach((s, i) => put(el[3 + i], s.at));
}
function hover(h, e) {
  if (h?.id !== hovered?.id || h?.i !== hovered?.i) { hovered = h; if (ui.data) count(); }
  if (!h) { if (e.target.id === 'holo') $('#tip').hidden = true; return; }
  const s = ui.data.sites.find(x => x.id === h.id), d = s.series[h.i];
  tip(e, d.date, s.hasData ? [[s.name, plural(d.real, 'real visit'), s.color.dark], ['All traffic', fmt(d.sessions)], ...(d.leads ? [['Leads', fmt(d.leads)]] : [])] : [[s.name, 'No data yet', s.color.dark]]);
}
async function hologram() {
  try {
    const { createScene } = await import('/scene.js');
    scene = createScene({ canvas: $('#holo'), anchor: $('#anchor'), still, onHover: hover, onPick: pick, onFrame: place });
    if (ui.data) { scene.setData(ui.data.sites, ui.scale, ui.days); scene.select(ui.site); }
  } catch { document.body.dataset.scene = 'off'; } // no 3D on this device: every number is still on the page
}

function tip(e, date, rows) {
  const t = $('#tip');
  t.innerHTML = `<b>${day(date, { weekday: 'short', month: 'short', day: 'numeric' })}</b>` + rows.map(([a, b, c]) => `<div><span class="${c ? 'key' : ''}" style="--c:${c ?? ''}">${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
  t.hidden = false;
  t.style.left = Math.min(e.clientX + 18, innerWidth - t.offsetWidth - 10) + 'px';
  t.style.top = Math.max(10, Math.min(e.clientY - t.offsetHeight - 14, innerHeight - t.offsetHeight - 10)) + 'px';
}

const color = s => s.color.dark;

function alerts() {
  const icon = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5 18.5 17h-17z"/><path d="M10 8v4M10 14.6v.1"/></svg>';
  $('#alerts').innerHTML = ui.data.sites.filter(s => s.state !== 'ok').map(s => `<div class="alert ${s.state === 'setup' ? '' : 'broken'}">${icon}<div><b>${esc(s.name)}:</b> ${esc(s.message)}</div></div>`).join('');
}

function dock() {
  $('#sites').innerHTML = ui.data.sites.map(s => {
    const c = s.current, p = s.previous, max = Math.max(1, ...s.series.map(d => d.real)), n = s.series.length;
    const pts = s.series.map((d, i) => `${(i / (n - 1) * 300).toFixed(1)},${(25 - d.real / max * 23).toFixed(1)}`).join(' L');
    return `<button class="glass" data-id="${s.id}" aria-pressed="${s.id === ui.site}" style="--c:${color(s)}"><span class="n">${esc(s.name)}</span>` + (s.hasData
      ? `<span class="v">${fmt(c.real)}</span><span class="s">Real visits, ${change(c.real, p.real) || 'none before'}</span><svg viewBox="0 0 300 26" preserveAspectRatio="none" aria-hidden="true"><path d="M${pts} L300,26 L0,26Z" fill="var(--c)" opacity=".22"/><path d="M${pts}" fill="none" stroke="var(--c)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`
      : '<span class="s">No data yet</span>') + '</button>';
  }).join('');
}

const links = s => `<div class="links">${[['Open site', s.url], ['Google Analytics', s.links.ga4], ['Clarity recordings', s.links.clarity]].filter(l => l[1]).map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`).join('')}</div>`;
function vitals() {
  const s = ui.data.sites.find(x => x.id === ui.site), el = $('#vitals'), c = s.current, p = s.previous;
  el.hidden = false; el.style.setProperty('--c', color(s));
  if (!s.hasData) { el.innerHTML = `<h2>${esc(s.name)}</h2><p style="margin-top:12px;color:var(--soft)">Google has not reported any visits yet. This fills in by itself once it does.</p>${links(s)}`; return; }
  const share = c.sessions ? c.real / c.sessions : 0, L = 2 * Math.PI * 46;
  const row = (t, v, sub = '', cls = '') => `<div><dt>${t}</dt><dd class="${cls}">${sub ? `<small>${sub}</small>` : ''}${v}</dd></div>`;
  el.innerHTML = `<h2>${esc(s.name)}</h2>
    <div class="gauge"><svg viewBox="0 0 108 108" aria-hidden="true"><circle cx="54" cy="54" r="46" fill="none" stroke="#7fdcff24" stroke-width="7"/><circle cx="54" cy="54" r="46" fill="none" stroke="var(--c)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${share * L} ${L}" transform="rotate(-90 54 54)" style="filter:drop-shadow(0 0 6px var(--c))" ${share ? '' : 'visibility="hidden"'}/><circle cx="54" cy="54" r="37" fill="none" stroke="#7fdcff55" stroke-dasharray="1 5.45"/><text x="54" y="63" text-anchor="middle">${Math.round(share * 100)}%</text></svg>
    <p><b>${fmt(c.real)} of ${fmt(c.sessions)}</b> visits look real. The rest are bots or left within seconds.</p></div>
    <dl>${row('Leads', fmt(c.leads), p.leads ? `was ${fmt(p.leads)}` : '', c.leads ? 'gold' : '')}${row('Started contact', fmt(c.intent), p.intent ? `was ${fmt(p.intent)}` : '')}${row('Real visits today', fmt(s.today))}</dl>${links(s)}`;
}

function bars(title, rows, empty, show = x => x) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div><h3>${title}</h3>${rows.length ? `<ul class="bars">${rows.map(r => `<li><div><span title="${esc(show(r.name))}">${esc(show(r.name))}</span><b>${fmt(r.value)}</b></div><i style="--w:${r.value / max * 100}%"></i></li>`).join('')}</ul>` : `<p>${empty}</p>`}</div>`;
}
const source = s => { const [a, b] = s.split(' / '); return a === '(direct)' ? 'Typed in or unknown' : a === '(not set)' ? 'Unknown' : b === 'organic' ? `${a} search` : b === 'cpc' ? `${a} ads` : a; };
const path = p => p === '/' ? 'Home page' : p;

function detail() {
  const s = ui.data.sites.find(x => x.id === ui.site), el = $('#detail');
  el.hidden = !s?.hasData; if (el.hidden) return;
  el.style.setProperty('--c', color(s));
  el.innerHTML = `<div class="dh"><h2>${esc(s.name)} day by day</h2><p class="legend"><span><i></i>Real visits</span><span><i class="p"></i>The ${ui.days} days before</span></p></div><div class="trend"></div>
    <div class="cols">${bars('Where real visits came from', s.sources, 'No real visits in this period.', source)}${bars('Pages real visitors saw', s.pages, 'No real visits in this period.', path)}${bars('Leads and contact', s.events.map(e => ({ name: e.label, value: e.value })), 'No forms, bookings or checkouts recorded in this period.')}</div>`;
  const box = el.querySelector('.trend'), W = Math.max(300, box.clientWidth), H = W < 600 ? 200 : 250, L = 34, B = 26, n = ui.days;
  const raw = Math.max(4, ...s.series.map(d => d.real), ...s.before.map(d => d.real)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 1e4].find(v => raw / v <= 4) ?? 25e3, max = Math.ceil(raw / step) * step;
  const X = i => L + (W - L - 6) * i / (n - 1), Y = v => 8 + (H - B - 8) * (1 - v / max), line = a => 'M' + a.map((d, i) => `${X(i).toFixed(1)},${Y(d.real).toFixed(1)}`).join(' L');
  let g = '';
  for (let v = 0; v <= max; v += step) g += `<path d="M${L},${Y(v)} H${W}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${fmt(v)}</text>`;
  const ticks = W < 600 ? 3 : 6;
  for (let t = 0; t < ticks; t++) { const i = Math.round(t * (n - 1) / (ticks - 1)); g += `<text x="${X(i)}" y="${H - 3}" text-anchor="${t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle'}">${day(s.series[i].date)}</text>`; }
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily visits to ${esc(s.name)} compared with the ${n} days before">${g}<path d="${line(s.before)}" fill="none" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="4 4" stroke-opacity=".75"/><path d="${line(s.series)} L${X(n - 1)},${Y(0)} L${X(0)},${Y(0)}Z" fill="var(--c)" fill-opacity=".16"/><path d="${line(s.series)}" fill="none" stroke="var(--c)" stroke-width="2.5" stroke-linejoin="round" style="filter:drop-shadow(0 0 7px var(--c))"/><circle r="5" fill="var(--c)" stroke="#fff" stroke-width="2" visibility="hidden"/></svg>`;
  const svg = box.firstChild, dot = svg.querySelector('circle');
  svg.onpointermove = e => {
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - svg.getBoundingClientRect().left) * W / svg.clientWidth - L) / (W - L - 6) * (n - 1)))), d = s.series[i];
    dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(d.real)); dot.setAttribute('visibility', 'visible');
    tip(e, d.date, [['Real visits', fmt(d.real)], [day(s.before[i].date), fmt(s.before[i].real)], ['All traffic', fmt(d.sessions)], ...(d.leads ? [['Leads', fmt(d.leads)]] : [])]);
  };
  svg.onpointerleave = () => { dot.setAttribute('visibility', 'hidden'); $('#tip').hidden = true; };
}

function messages() {
  const list = ui.data.messages ?? [];
  $('#messages').hidden = !list.length;
  $('#messages').innerHTML = list.length ? `<h2>Latest messages</h2>${list.map(m => `<details style="--c:${m.color?.dark ?? 'var(--soft)'}"><summary><span class="key"><b>${esc(m.name)}</b>${m.company ? `, ${esc(m.company)}` : ''}</span><span>${esc(m.site)}, ${new Date(m.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></summary><p>${esc(m.body)}</p><a href="mailto:${encodeURIComponent(m.email)}">Email ${esc(m.email)}</a>${m.emailed ? '' : '<p class="warn">The email alert for this one did not send.</p>'}</details>`).join('')}` : '';
}

function draw() {
  document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === ui.days));
  document.querySelectorAll('[data-scale]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scale === ui.scale));
  if (!ui.data) return;
  headline(); alerts(); labels(); dock(); vitals(); detail(); messages();
  scene?.setData(ui.data.sites, ui.scale, ui.days); scene?.select(ui.site);
  if (!ui.shown) { ui.shown = true; requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('booting'))); }
}
function pick(id) { ui.site = id; store.set('site', id); hovered = null; labels(); dock(); vitals(); detail(); scene?.select(id); }

// Spoken briefing, using the voices already on this computer. Nothing is sent anywhere.
function briefing() {
  const live = ui.data.sites.filter(s => s.hasData), n = (v, w) => `${v || 'no'} ${w}${v === 1 ? '' : 's'}`, h = new Date().getHours();
  const total = live.reduce((t, s) => t + s.current.real, 0), leads = live.reduce((t, s) => t + s.current.leads, 0);
  const each = live.map(s => { const { real, leads, intent } = s.current, was = s.previous.real; return `${s.name} had ${n(real, 'real visit')}${was ? `, ${real > was ? 'up from' : real < was ? 'down from' : 'the same as'} ${was}` : ''}${leads ? `, and ${n(leads, 'lead')}` : intent ? `. ${intent} ${intent === 1 ? 'person' : 'visitors'} started contact` : ''}.`; });
  const top = live.flatMap(s => s.series.map(d => ({ ...d, name: s.name }))).sort((a, b) => b.real - a.real)[0];
  const quiet = ui.data.sites.filter(s => !s.hasData).map(s => s.name), bad = ui.data.sites.filter(s => s.state !== 'ok').map(s => `${s.name}: ${s.message}`), msg = ui.data.messages?.[0];
  return [`Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, Connor.`, `Over the last ${ui.days} days, your sites had ${n(total, 'real visit')} and ${n(leads, 'lead')}.`, ...each,
    top?.real && `The busiest day was ${day(top.date, { month: 'long', day: 'numeric' })}, with ${top.real} on ${top.name}.`,
    msg && `The latest message is from ${msg.name}${msg.company ? ` at ${msg.company}` : ''}.`,
    quiet.length && `There is no data yet from ${quiet.join(' or ')}.`, ...bad].filter(Boolean);
}
const talk = window.speechSynthesis; talk?.getVoices();
function hush() { talk.cancel(); ui.saying = 0; scene?.speak(false); $('#brief').setAttribute('aria-pressed', false); $('#brief span').textContent = 'Brief me'; if (ui.data) headline(); }
function brief() {
  if (ui.saying) return hush();
  if (!ui.data?.sites.some(s => s.hasData)) return;
  const run = ui.saying = Date.now(), lines = briefing(), voices = talk.getVoices().filter(v => v.lang.startsWith('en'));
  const voice = ['Google UK English Male', 'Microsoft Ryan', 'Daniel', 'Arthur'].map(k => voices.find(v => v.name.includes(k))).find(Boolean) ?? voices.find(v => v.lang === 'en-GB') ?? voices[0];
  $('#brief').setAttribute('aria-pressed', true); $('#brief span').textContent = 'Stop'; scene?.speak(true);
  const next = i => {
    if (ui.saying !== run) return; if (i >= lines.length) return hush();
    const u = ui.line = new SpeechSynthesisUtterance(lines[i].replace(/\.com/g, ' dot com')); if (voice) u.voice = voice; u.rate = 1.02; u.pitch = .92;
    $('#sub').textContent = lines[i]; u.onboundary = () => scene?.beat(); u.onend = () => next(i + 1); u.onerror = () => { if (ui.saying === run) hush(); }; talk.speak(u);
  };
  next(0);
}
if (!talk) $('#brief').hidden = true;

async function load() {
  try {
    const r = await fetch(`/api/data?days=${ui.days}`);
    if (!r.ok) throw 0;
    const data = await r.json();
    if (data.days !== ui.days) return; // a newer period was chosen while this one loaded
    data.sites.forEach(s => { s.todayBox = { n: s.today }; });
    ui.data = data;
    if (!data.sites.some(s => s.id === ui.site && s.hasData)) ui.site = (data.sites.find(s => s.hasData) ?? data.sites[0]).id;
    draw();
  } catch {
    if (!ui.data) { $('#headline').textContent = 'The dashboard did not load'; document.body.classList.remove('booting'); }
    $('#sub').textContent = 'Reload the page. If it keeps happening, your sign-in may have expired.';
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-id]'); if (!b) return;
  if (b.dataset.days) { ui.days = +b.dataset.days; store.set('days', ui.days); draw0(); load(); }
  else if (b.dataset.scale) { ui.scale = b.dataset.scale; store.set('scale', ui.scale); draw(); }
  else { const id = b.closest('[data-id]')?.dataset.id; if (id) { pick(id); } }
});
const draw0 = () => document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === ui.days));
$('#brief').addEventListener('click', brief);
$('#refresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Updating';
  try {
    const r = await fetch('/api/refresh', { method: 'POST', headers: { 'x-dashboard': '1' } });
    if (r.ok) await load(); else $('#sub').textContent = (await r.json()).error;
  } catch { $('#sub').textContent = 'The update did not go through. Check your connection and try again.'; }
  b.disabled = false; b.textContent = 'Update now';
});
let w = innerWidth;
addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (ui.data) detail(); } });
setInterval(() => { if (!document.hidden) load(); }, 15 * 60_000);
document.body.classList.add('booting'); draw(); load(); hologram();
