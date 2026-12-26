const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Number(n).toLocaleString('en-US');
const day = (d, o = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const plural = (n, one, many = one + 's') => `${fmt(n)}\u00a0${n === 1 ? one : many}`;
const dark = matchMedia('(prefers-color-scheme:dark)');
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const ui = { days: +store.get('days', 30), scale: store.get('scale', 'shared'), site: store.get('site', ''), data: null, risen: false };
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
  $('#headline').textContent = `${plural(visits, 'real visit')} and ${plural(leads, 'lead')} across ${plural(live.length, 'site')}`;
  const p = was ? Math.round((visits - was) / was * 100) : null;
  const trend = p === null ? '' : p === 0 ? 'Real visits are level with' : `Real visits are ${p > 0 ? 'up' : 'down'} ${fmt(Math.abs(p))}% on`;
  const at = Math.max(...live.map(s => s.updatedAt));
  $('#sub').textContent = [all > visits && `Another ${plural(all - visits, 'visit')} looked like bots or left within seconds.`, trend && `${trend} the ${ui.days} days before.`, intent && `Visitors started contact or checkout ${plural(intent, 'time')}.`,
    `Full days through ${day(live[0].series.at(-1).date)}, plus ${plural(sum('todayBox', 'n'), 'real visit')} so far today.`,
    `Updated ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`].filter(Boolean).join(' ');
}

// The skyline: one ridge per site, daily visits as its height, a sun above any day that brought a lead.
function ridges() {
  const sites = ui.data.sites, box = $('#ridges'), W = Math.max(340, box.clientWidth), small = W < 820;
  const pad = small ? 16 : Math.max(24, (W - 1240) / 2), x0 = small ? 0 : pad + 230, x1 = W, foot = small ? 0 : 44;
  const gap = small ? 104 : 112, peak = small ? 92 : 148, top = peak + (small ? 44 : 34), H = top + gap * (sites.length - 1) + (small ? 94 : 74);
  const n = ui.days, X = i => x0 + (x1 - x0) * i / (n - 1);
  const maxAll = Math.max(1, ...sites.flatMap(s => s.series.map(d => d.real)));
  let defs = '', out = '';
  sites.forEach((s, k) => {
    const base = top + gap * k, c = s.color.dark, max = ui.scale === 'each' ? Math.max(1, ...s.series.map(d => d.real)) : maxAll;
    const Y = v => base - v / max * peak, pts = s.series.map((d, i) => [X(i), Y(d.real)]);
    defs += `<linearGradient id="g${k}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${base - peak}" y2="${base + gap}"><stop offset="0" stop-color="${c}"/><stop offset=".56" stop-color="color-mix(in srgb,${c} 50%,#1b2658)"/><stop offset="1" stop-color="#1d2756"/></linearGradient>`;
    const crest = pts.map(p => p.map(v => v.toFixed(1)).join()).join(' L');
    const label = small ? [pad, base + 24, base + 46] : [pad, base - 36, base - 14];
    const info = s.hasData ? `${plural(s.current.real, 'real visit')}${s.current.leads ? `, ${plural(s.current.leads, 'lead')}` : ''}` : 'Not tracking yet';
    out += `<g class="site" data-id="${s.id}" tabindex="0" role="button" aria-label="${esc(`${s.name}: ${info}. Show details`)}">
      <rect x="0" y="${base}" width="${W}" height="${H - base}" fill="url(#g${k})"/>
      ${s.hasData ? `<g class="${ui.risen ? '' : 'rise'}" style="animation-delay:${k * 90}ms"><path d="M${x0 - foot},${base + .5} L${crest} L${x1},${base + .5}Z" fill="url(#g${k})"/>
      <path class="crest" d="M${crest}" fill="none" stroke="color-mix(in srgb,${c} 62%,#fff)" stroke-width="2" stroke-linejoin="round"/></g>`
      : `<path d="M${x0},${base} H${x1 - pad}" stroke="#ffffff88" stroke-width="2" stroke-dasharray="3 7"/>`}
      ${s.series.map((d, i) => d.leads ? `<circle cx="${X(i)}" cy="${Y(d.real) - 15}" r="13" fill="#ffdf9e" opacity=".2"/><circle cx="${X(i)}" cy="${Y(d.real) - 15}" r="6" fill="#ffdf9e"/>${d.leads > 1 ? `<text x="${X(i) + 11}" y="${Y(d.real) - 10}" font-size="14" font-weight="600">${d.leads}</text>` : ''}` : '').join('')}
      <text x="${label[0]}" y="${label[1]}" font-size="19" font-weight="650">${esc(s.name)}</text>
      <text x="${label[0]}" y="${label[2]}" font-size="16" fill-opacity=".86">${esc(info)}</text></g>`;
  });
  const ticks = small ? 3 : 6, dates = sites[0].series, fy = H - (small ? 8 : 16);
  for (let t = 0; t < ticks; t++) { const i = Math.round(t * (n - 1) / (ticks - 1)); out += `<text x="${Math.max(small ? pad : 0, Math.min(X(i), W - 16))}" y="${fy}" font-size="14" fill-opacity=".8" text-anchor="${t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle'}">${day(dates[i].date)}</text>`; }
  if (!small && sites.some(s => s.current.leads)) out += `<circle cx="${pad + 6}" cy="${fy - 5}" r="6" fill="#ffdf9e"/><text x="${pad + 20}" y="${fy}" font-size="14" fill-opacity=".9">A lead came in</text>`;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Daily visits by site"><defs>${defs}</defs>${out}<path id="cross" stroke="#fff" stroke-opacity=".7" visibility="hidden" pointer-events="none"/></svg>`;
  ui.risen = true;
  const svg = box.firstChild, cross = svg.querySelector('#cross');
  svg.onpointermove = e => {
    const x = (e.clientX - svg.getBoundingClientRect().left) * W / svg.clientWidth, i = Math.round((x - x0) / (x1 - x0) * (n - 1));
    if (x < x0 - 12 || i < 0 || i >= n) return svg.onpointerleave();
    cross.setAttribute('d', `M${X(i)},${top - peak - 10} V${H - 34}`); cross.setAttribute('visibility', 'visible');
    tip(e, dates[i].date, sites.filter(s => s.hasData).map(s => [s.name, fmt(s.series[i].real) + (s.series[i].leads ? `, ${plural(s.series[i].leads, 'lead')}` : ''), s.color.dark]));
  };
  svg.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); $('#tip').hidden = true; };
}

function tip(e, date, rows) {
  const t = $('#tip');
  t.innerHTML = `<b>${day(date, { weekday: 'short', month: 'short', day: 'numeric' })}</b>` + rows.map(([a, b, c]) => `<div><span class="${c ? 'key' : ''}" style="--c:${c ?? ''}">${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
  t.hidden = false;
  t.style.left = Math.min(e.clientX + 18, innerWidth - t.offsetWidth - 10) + 'px';
  t.style.top = Math.max(10, Math.min(e.clientY - t.offsetHeight - 14, innerHeight - t.offsetHeight - 10)) + 'px';
}

const color = s => dark.matches ? s.color.dark : s.color.light;

function alerts() {
  const icon = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5 18.5 17h-17z"/><path d="M10 8v4M10 14.6v.1"/></svg>';
  $('#alerts').innerHTML = ui.data.sites.filter(s => s.state !== 'ok').map(s => `<div class="alert ${s.state === 'setup' ? '' : 'broken'}">${icon}<div><b>${esc(s.name)}:</b> ${esc(s.message)}</div></div>`).join('');
}

function table() {
  const row = s => {
    const c = s.current, p = s.previous, cell = (l, v, sub = '') => `<td data-l="${l}">${v}<small>${sub}</small></td>`;
    return `<tr data-id="${s.id}" ${s.id === ui.site ? 'data-on' : ''} style="--c:${color(s)}"><td><button class="name" aria-pressed="${s.id === ui.site}">${esc(s.name)}</button></td>` +
      (s.hasData ? cell('Real visits', fmt(c.real), change(c.real, p.real)) + cell('All traffic', fmt(c.sessions), c.sessions ? `${Math.round(c.real / c.sessions * 100)}% real` : '')
        + cell('Leads', fmt(c.leads), p.leads ? `was ${fmt(p.leads)}` : '') + cell('Started contact', fmt(c.intent)) + cell('Today', fmt(s.today))
        : '<td colspan="5" class="none">No data yet</td>') + '</tr>';
  };
  $('#sites').innerHTML = `<table><thead><tr><th>Site</th><th title="Stayed over 10 seconds, saw a second page or made contact, and did not come from a data center">Real visits</th><th>All traffic</th><th>Leads</th><th>Started contact</th><th>Today</th></tr></thead><tbody>${ui.data.sites.map(row).join('')}</tbody></table>`;
}

function bars(title, rows, empty, show = x => x) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div><h3>${title}</h3>${rows.length ? `<ul class="bars">${rows.map(r => `<li><div><span title="${esc(show(r.name))}">${esc(show(r.name))}</span><b>${fmt(r.value)}</b></div><i style="--w:${r.value / max * 100}%"></i></li>`).join('')}</ul>` : `<p>${empty}</p>`}</div>`;
}
const source = s => { const [a, b] = s.split(' / '); return a === '(direct)' ? 'Typed in or unknown' : a === '(not set)' ? 'Unknown' : b === 'organic' ? `${a} search` : b === 'cpc' ? `${a} ads` : a; };
const path = p => p === '/' ? 'Home page' : p;

function detail() {
  const s = ui.data.sites.find(x => x.id === ui.site), el = $('#detail');
  if (!s?.hasData) { el.innerHTML = ''; return; }
  el.style.setProperty('--c', color(s));
  const links = [['Open site', s.url], ['Google Analytics', s.links.ga4], ['Clarity recordings', s.links.clarity]].filter(l => l[1]);
  el.innerHTML = `<div class="dh"><h2>${esc(s.name)}</h2>${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`).join('')}</div>
    <p class="legend"><span><i></i>Real visits a day</span><span><i class="p"></i>The ${ui.days} days before</span></p><div class="trend"></div>
    <div class="cols">${bars('Where real visits came from', s.sources, 'No real visits in this period.', source)}${bars('Pages real visitors saw', s.pages, 'No real visits in this period.', path)}${bars('Leads and contact', s.events.map(e => ({ name: e.label, value: e.value })), 'No forms, bookings or checkouts recorded in this period.')}</div>`;
  const box = el.querySelector('.trend'), W = Math.max(300, box.clientWidth), H = W < 600 ? 200 : 250, L = 34, B = 26, n = ui.days;
  const raw = Math.max(4, ...s.series.map(d => d.real), ...s.before.map(d => d.real)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 1e4].find(v => raw / v <= 4) ?? 25e3, max = Math.ceil(raw / step) * step;
  const X = i => L + (W - L - 6) * i / (n - 1), Y = v => 8 + (H - B - 8) * (1 - v / max), line = a => 'M' + a.map((d, i) => `${X(i).toFixed(1)},${Y(d.real).toFixed(1)}`).join(' L');
  let g = '';
  for (let v = 0; v <= max; v += step) g += `<path d="M${L},${Y(v)} H${W}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${fmt(v)}</text>`;
  const ticks = W < 600 ? 3 : 6;
  for (let t = 0; t < ticks; t++) { const i = Math.round(t * (n - 1) / (ticks - 1)); g += `<text x="${X(i)}" y="${H - 3}" text-anchor="${t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle'}">${day(s.series[i].date)}</text>`; }
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily visits to ${esc(s.name)} compared with the ${n} days before">${g}<path d="${line(s.before)}" fill="none" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="4 4" stroke-opacity=".75"/><path d="${line(s.series)} L${X(n - 1)},${Y(0)} L${X(0)},${Y(0)}Z" fill="var(--c)" fill-opacity=".13"/><path d="${line(s.series)}" fill="none" stroke="var(--c)" stroke-width="2.5" stroke-linejoin="round"/><circle r="5" fill="var(--c)" stroke="var(--panel)" stroke-width="2" visibility="hidden"/></svg>`;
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
  $('#messages').innerHTML = list.length ? `<h2>Latest messages</h2>${list.map(m => `<details style="--c:${m.color ? (dark.matches ? m.color.dark : m.color.light) : 'var(--soft)'}"><summary><span class="key"><b>${esc(m.name)}</b>${m.company ? `, ${esc(m.company)}` : ''}</span><span>${esc(m.site)}, ${new Date(m.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></summary><p>${esc(m.body)}</p><a href="mailto:${encodeURIComponent(m.email)}">Email ${esc(m.email)}</a>${m.emailed ? '' : '<p class="warn">The email alert for this one did not send.</p>'}</details>`).join('')}` : '';
}

function draw() {
  document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === ui.days));
  document.querySelectorAll('[data-scale]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scale === ui.scale));
  if (!ui.data) return;
  headline(); ridges(); alerts(); table(); messages(); detail();
}
function pick(id) { ui.site = id; store.set('site', id); table(); detail(); }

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
    if (!ui.data) $('#headline').textContent = 'The dashboard did not load';
    $('#sub').textContent = 'Reload the page. If it keeps happening, your sign-in may have expired.';
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-id]'); if (!b) return;
  if (b.dataset.days) { ui.days = +b.dataset.days; store.set('days', ui.days); draw0(); load(); }
  else if (b.dataset.scale) { ui.scale = b.dataset.scale; store.set('scale', ui.scale); draw(); }
  else { const id = b.closest('[data-id]')?.dataset.id; if (id) { pick(id); if (b.closest('#ridges')) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } }
});
const draw0 = () => document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === ui.days));
$('#ridges').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const g = e.target.closest('[data-id]'); if (g) { e.preventDefault(); pick(g.dataset.id); } } });
$('#refresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Updating';
  try {
    const r = await fetch('/api/refresh', { method: 'POST', headers: { 'x-dashboard': '1' } });
    if (r.ok) await load(); else $('#sub').textContent = (await r.json()).error;
  } catch { $('#sub').textContent = 'The update did not go through. Check your connection and try again.'; }
  b.disabled = false; b.textContent = 'Update now';
});
let w = innerWidth;
addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; draw(); } });
dark.addEventListener('change', draw);
setInterval(() => { if (!document.hidden) load(); }, 15 * 60_000);
draw(); load();
