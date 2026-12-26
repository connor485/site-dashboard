const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Number(n).toLocaleString('en-US');
const day = (d, o = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const plural = (n, one, many = one + 's') => `${fmt(n)}\u00a0${n === 1 ? one : many}`;
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const ui = { days: +store.get('days', 30), view: store.get('view', 'total'), site: store.get('site', ''), data: null };
if (![7, 30, 90].includes(ui.days)) ui.days = 30;

// Everything on the page reads from this: one line of totals, and each site's days.
function totals() {
  const sites = ui.data.sites, sum = (k, f) => sites.reduce((n, s) => n + (s[k]?.[f] ?? 0), 0), n = ui.days;
  const days = Array.from({ length: n }, (_, i) => ({ date: sites[0].series[i].date, real: sites.reduce((t, s) => t + s.series[i].real, 0), before: sites.reduce((t, s) => t + s.before[i].real, 0), leads: sites.reduce((t, s) => t + s.series[i].leads, 0) }));
  const now = {}, was = {}; for (const f of ['real', 'sessions', 'leads', 'intent']) { now[f] = sum('current', f); was[f] = sum('previous', f); }
  return { now, was, days, live: sites.filter(s => s.hasData) };
}

// Small starting numbers make big percentages, so those are shown as a plain "from X".
function change(now, was) {
  if (now === was) return 'No change';
  const dir = now > was ? 'up' : 'down';
  if (was < 10) return `<span class="${dir}">${dir === 'up' ? 'Up' : 'Down'}</span> from ${fmt(was)}`;
  return `<span class="${dir}">${now > was ? '+' : '\u2212'}${fmt(Math.abs(Math.round((now - was) / was * 100)))}%</span> from ${fmt(was)}`;
}

function lead(t) {
  const { now, was, days } = t, p = was.real ? Math.round((now.real - was.real) / was.real * 100) : null;
  if (!t.live.length) { $('#headline').textContent = 'No traffic data yet'; $('#sub').textContent = 'The table below fills in as soon as Google reports the first visits.'; return; }
  const move = p === null || was.real < 10 ? plural(now.real, 'real visit') : Math.abs(p) < 5 ? 'Real traffic is flat' : `Real traffic is ${p > 0 ? 'up' : 'down'} ${fmt(Math.abs(p))}%`;
  $('#headline').textContent = now.leads ? `${move}, with ${plural(now.leads, 'lead')}` : `${move}, with no leads recorded`;
  $('#sub').textContent = `${plural(now.real, 'real visit')} across ${plural(t.live.length, 'site')} from ${day(days[0].date)} to ${day(days.at(-1).date)}, compared with ${fmt(was.real)} in the ${ui.days} days before.`;
  $('#stamp').textContent = `Updated ${new Date(Math.max(...t.live.map(s => s.updatedAt))).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

function kpis({ now, was, live }) {
  const rate = (a, b) => b ? (a / b * 100).toFixed(1).replace(/\.0$/, '') + '%' : '0%';
  const today = live.reduce((n, s) => n + s.today, 0);
  $('#kpis').innerHTML = [
    ['Real visits', fmt(now.real), change(now.real, was.real)],
    ['Leads', fmt(now.leads), change(now.leads, was.leads)],
    ['Visits that became leads', rate(now.leads, now.real), `${rate(was.leads, was.real)} before`],
    ['Traffic that is real', pct(now.real, now.sessions) + '%', `${pct(was.real, was.sessions)}% before`],
    ['Real visits today', fmt(today), 'So far, not in the totals'],
  ].map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}</dd><p>${c}</p></div>`).join('');
}

function notes({ now, days, live }) {
  const out = [], by = [...live].sort((a, b) => b.current.real - a.current.real), top = by[0];
  if (!now.leads) out.push([`${now.intent ? 'Interest has not turned into leads' : 'No contact recorded'}`, now.intent ? `${plural(now.intent, 'visitor')} started contact or checkout, but none finished.` : `No form, booking or checkout was recorded.${days[0].date < '2026-12-25' ? ' Solara Pro and connorhaney.com only began tracking these on Dec 25.' : ''}`]);
  else { const best = [...live].sort((a, b) => b.current.leads - a.current.leads)[0]; out.push([`${best.name} brings the leads`, `${fmt(best.current.leads)} of ${plural(now.leads, 'lead')} came from ${best.name}.`]); }
  if (top?.current.real && live.length > 1) out.push([`${top.name} drives ${pct(top.current.real, now.real)}% of real visits`, `${fmt(top.current.real)} of ${fmt(now.real)}. ${by[1].current.real ? `${by[1].name} is next with ${fmt(by[1].current.real)}.` : 'The other sites had none.'}`]);
  const junk = now.sessions - now.real;
  if (junk > now.real) out.push([`${pct(junk, now.sessions)}% of traffic is noise`, `${fmt(junk)} of ${plural(now.sessions, 'visit')} looked like bots or left within seconds. They are left out of the real numbers.`]);
  const seen = live.flatMap(s => s.sources), all = seen.reduce((n, x) => n + x.value, 0), blind = seen.filter(x => /^\((direct|not set)\)/.test(x.name)).reduce((n, x) => n + x.value, 0);
  if (all && blind / all >= .5) out.push([`${pct(blind, all)}% of real visits have no known source`, 'They typed the address or used an untagged link. Tagged links in emails and posts would show what is working.']);
  const peak = days.reduce((a, b) => b.real > a.real ? b : a);
  if (peak.real > 2) out.push([`Busiest day: ${day(peak.date, { month: 'long', day: 'numeric' })}`, `${plural(peak.real, 'real visit')}, against an average of ${(now.real / ui.days).toFixed(1)} a day.`]);
  $('#notes').innerHTML = out.slice(0, 4).map(([a, b]) => `<p><b>${esc(a)}</b>${esc(b)}</p>`).join('');
}

const steps = (top, ticks) => { const s = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 1e4].find(v => top / v <= ticks) ?? 25e3; return [s, Math.max(1, Math.ceil(top / s)) * s]; };
function chart(t) {
  const box = $('#chart'), W = Math.max(300, box.clientWidth), small = W < 620, H = small ? 280 : 380, n = ui.days, run = ui.view === 'total', sites = t.live.filter(s => s.current.real);
  const L = 36, R = run && !small ? 168 : 6, T = 14, B = 30, X = i => L + (W - L - R) * (run ? i / (n - 1) : (i + .5) / n);
  const cum = a => { let c = 0; return a.map(v => c += v); };
  const total = cum(t.days.map(d => d.real)), before = cum(t.days.map(d => d.before)), each = sites.map(s => cum(s.series.map(d => d.real)));
  const [step, max] = steps(run ? Math.max(4, total.at(-1), before.at(-1)) : Math.max(4, ...t.days.map(d => d.real)), 5), Y = v => T + (H - T - B) * (1 - v / max);
  $('#t-chart').textContent = run ? 'Real visits, running total' : 'Real visits by day';
  let g = '';
  for (let v = 0; v <= max; v += step) g += `<path d="M${L},${Y(v)} H${W - R}" stroke="${v ? '#e4e9ef' : '#0c2340'}"/><text x="${L - 10}" y="${Y(v) + 5}" text-anchor="end">${fmt(v)}</text>`;
  const marks = small ? 3 : 6; for (let k = 0; k < marks; k++) { const i = Math.round(k * (n - 1) / (marks - 1)); g += `<text x="${X(i)}" y="${H - 6}" text-anchor="${k === 0 && run ? 'start' : k === marks - 1 && (run || small) ? 'end' : 'middle'}">${day(t.days[i].date)}</text>`; }
  if (run) {
    const line = a => 'M' + a.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' L');
    g += `<path d="${line(total)} L${X(n - 1)},${Y(0)} L${X(0)},${Y(0)}Z" fill="#0c2340" opacity=".05"/><path d="${line(before)}" fill="none" stroke="#8492a6" stroke-width="1.75" stroke-dasharray="5 4"/>`;
    g += each.map((a, k) => `<path d="${line(a)}" fill="none" stroke="${sites[k].color}" stroke-width="2" stroke-linejoin="round"/>`).join('') + `<path d="${line(total)}" fill="none" stroke="#0c2340" stroke-width="3" stroke-linejoin="round"/>`;
    if (!small) {
      const ends = [['All sites', total.at(-1)], ['Period before', before.at(-1)], ...sites.map((s, k) => [s.name, each[k].at(-1)])].map(([a, v]) => ({ a, v, y: Y(v) })).sort((a, b) => a.y - b.y);
      for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 20);
      const over = ends.at(-1).y - Y(0); if (over > 0) for (let k = ends.length - 1, y = Y(0); k >= 0; k--, y -= 20) ends[k].y = Math.min(ends[k].y, y);
      g += ends.map(e => `<text class="end" x="${W - R + 10}" y="${e.y + 5}">${esc(e.a)} <tspan font-weight="700">${fmt(e.v)}</tspan></text>`).join('');
    }
  } else {
    const w = Math.max(2, Math.min(34, (W - L - R) / n * .7));
    t.days.forEach((d, i) => { let at = 0; for (const s of sites) { const v = s.series[i].real; if (v) { g += `<rect x="${X(i) - w / 2}" y="${Y(at + v)}" width="${w}" height="${Math.max(1, Y(at) - Y(at + v) - (at ? 2 : 0))}" fill="${s.color}"/>`; at += v; } } });
  }
  t.days.forEach((d, i) => { if (d.leads) { const y = Y(run ? total[i] : d.real) - (run ? 0 : 12); g += `<path d="M${X(i)},${y - 7} l7,7 l-7,7 l-7,-7z" fill="#0c2340" stroke="#fff" stroke-width="2"/>`; } });
  $('#legend').innerHTML = [...(run ? [['', 'All sites', '#0c2340'], ['p', `The ${n} days before`, '']] : []), ...sites.map(s => [run ? '' : 'b', s.name, s.color]), ...(t.now.leads ? [['d', 'Lead', '']] : [])].map(([c, a, k]) => `<span><i class="${c}" style="--c:${k}"></i>${esc(a)}</span>`).join('');
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${run ? `Running total of real visits: ${total.at(-1)} this period, ${before.at(-1)} the period before` : 'Real visits each day by site'}">${g}<path id="cross" stroke="#0c2340" stroke-opacity=".45" visibility="hidden"/></svg>`;
  const svg = box.firstChild, cross = svg.querySelector('#cross');
  svg.onpointermove = e => {
    const x = (e.clientX - svg.getBoundingClientRect().left) * W / svg.clientWidth, f = (x - L) / (W - L - R), i = Math.max(0, Math.min(n - 1, run ? Math.round(f * (n - 1)) : Math.floor(f * n))), d = t.days[i];
    cross.setAttribute('d', `M${X(i)},${T} V${Y(0)}`); cross.setAttribute('visibility', run ? 'visible' : 'hidden');
    tip(e, d.date, [['All sites', fmt(run ? total[i] : d.real)], ...sites.map((s, k) => [s.name, fmt(run ? each[k][i] : s.series[i].real), s.color]), ['Period before', fmt(run ? before[i] : d.before)], ...(d.leads ? [['Leads that day', fmt(d.leads)]] : [])]);
  };
  svg.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); $('#tip').hidden = true; };
}

function tip(e, date, rows) {
  const t = $('#tip');
  t.innerHTML = `<b>${day(date, { weekday: 'short', month: 'short', day: 'numeric' })}</b>` + rows.map(([a, b, c]) => `<div><span class="${c ? 'key' : ''}" style="--c:${c ?? ''}">${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
  t.hidden = false;
  t.style.left = Math.max(10, e.clientX + 18 + t.offsetWidth > innerWidth - 10 ? e.clientX - t.offsetWidth - 18 : e.clientX + 18) + 'px';
  t.style.top = Math.max(10, Math.min(e.clientY - t.offsetHeight - 14, innerHeight - t.offsetHeight - 10)) + 'px';
}

function table({ now }) {
  const cell = (l, v, c = '') => `<td data-l="${l}" class="${c}">${v}</td>`;
  const spark = s => { const v = s.series.map(d => d.real), m = Math.max(1, ...v); return `<svg viewBox="0 0 150 30" preserveAspectRatio="none" aria-hidden="true"><path d="M${v.map((y, i) => `${(i / (v.length - 1) * 150).toFixed(1)},${(28 - y / m * 26).toFixed(1)}`).join(' L')}" fill="none" stroke="${s.color}" stroke-width="1.75" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`; };
  const row = s => { const c = s.current; return `<tr data-id="${s.id}" ${s.id === ui.site ? 'data-on' : ''} style="--c:${s.color}"><td><button class="site key" aria-pressed="${s.id === ui.site}">${esc(s.name)}</button></td>` + (!s.hasData || !c.sessions && !s.previous.sessions && !s.today
    ? '<td colspan="8" class="none">Waiting for its first visits</td>'
    : `<td class="spark">${spark(s)}</td>` + cell('Real visits', fmt(c.real), 'big') + cell('Change', change(c.real, s.previous.real)) + cell('Share', pct(c.real, now.real) + '%', 'opt') + cell('All traffic', fmt(c.sessions)) + cell('Started contact', fmt(c.intent)) + cell('Leads', fmt(c.leads)) + cell('Today', fmt(s.today))) + '</tr>'; };
  $('#sites').innerHTML = `<table><thead><tr><th>Site</th><th class="spark">Real visits by day</th><th title="Stayed over 10 seconds, saw a second page or made contact, and did not come from a data center">Real visits</th><th>Change</th><th class="opt">Share</th><th>All traffic</th><th>Started contact</th><th>Leads</th><th>Today</th></tr></thead><tbody>${ui.data.sites.map(row).join('')}</tbody></table>`;
}

const source = s => { const [a, b] = s.split(' / '); return a === '(direct)' ? 'Typed in or unknown' : a === '(not set)' ? 'Unknown' : b === 'organic' ? `${a[0].toUpperCase()}${a.slice(1)} search` : b === 'cpc' ? `${a[0].toUpperCase()}${a.slice(1)} ads` : a; };
const path = p => p === '/' ? 'Home page' : p;
function bars(title, rows, empty) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div><h3>${title}</h3>${rows.length ? `<ul class="bars">${rows.map(r => `<li><div><span title="${esc(r.name)}">${esc(r.name)}</span><b>${r.note ? `<small>${r.note}</small>` : ''}${fmt(r.value)}</b></div><i style="--w:${r.value / max * 100}%"></i></li>`).join('')}</ul>` : `<p>${empty}</p>`}</div>`;
}
function detail() {
  const s = ui.data.sites.find(x => x.id === ui.site), el = $('#detail'), c = s.current, none = 'No real visits in this period.';
  el.hidden = !s.hasData; if (el.hidden) return;
  const links = [['Open site', s.url], ['Google Analytics', s.links.ga4], ['Clarity recordings', s.links.clarity]].filter(l => l[1]);
  const funnel = [['All traffic', c.sessions], ['Real visits', c.real, c.sessions && `${pct(c.real, c.sessions)}% of traffic`], ['Started contact', c.intent], ['Leads', c.leads]].map(([name, value, note]) => ({ name, value, note }));
  el.innerHTML = `<div class="dh"><h2>${esc(s.name)}</h2>${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`).join('')}</div>
    <div class="cols">${bars('From visit to lead', funnel, '')}${bars('Where real visits came from', s.sources.map(x => ({ ...x, name: source(x.name) })), none)}${bars('Pages real visitors saw', s.pages.map(x => ({ ...x, name: path(x.name) })), none)}</div>`;
}

function alerts() {
  $('#alerts').innerHTML = ui.data.sites.filter(s => s.state !== 'ok').map(s => `<div class="alert ${s.state === 'setup' ? '' : 'broken'}"><b>${esc(s.name)}:</b> ${esc(s.message)}</div>`).join('');
}
function messages() {
  const all = ui.data.messages ?? [];
  $('#messages').innerHTML = all.length ? `<h2>Latest messages</h2>${all.map(m => `<details style="--c:${m.color ?? 'var(--soft)'}"><summary><span class="key"><b>${esc(m.name)}</b>${m.company ? `, ${esc(m.company)}` : ''}</span><span>${esc(m.site)}, ${new Date(m.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></summary><p>${esc(m.body)}</p><a href="mailto:${encodeURIComponent(m.email)}">Email ${esc(m.email)}</a>${m.emailed ? '' : '<p class="warn">The email alert for this one did not send.</p>'}</details>`).join('')}` : '';
}

const press = () => { for (const k of ['days', 'view']) document.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === String(ui[k]))); };
function draw() {
  press(); if (!ui.data) return;
  $('#body').hidden = false; const t = totals();
  lead(t); alerts(); kpis(t); chart(t); notes(t); table(t); detail(); messages();
}
async function load() {
  try {
    const r = await fetch(`/api/data?days=${ui.days}`); if (!r.ok) throw 0;
    const data = await r.json(); if (data.days !== ui.days) return; // a newer period was chosen while this one loaded
    ui.data = data;
    if (!data.sites.some(s => s.id === ui.site && s.hasData)) ui.site = (data.sites.find(s => s.hasData) ?? data.sites[0]).id;
    draw();
  } catch {
    if (!ui.data) $('#headline').textContent = 'The report did not load';
    $('#sub').textContent = 'Reload the page. If it keeps happening, your sign-in may have expired.';
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-id]'); if (!b) return;
  if (b.dataset.days) { ui.days = +b.dataset.days; store.set('days', ui.days); press(); load(); }
  else if (b.dataset.view) { ui.view = b.dataset.view; store.set('view', ui.view); press(); chart(totals()); }
  else { const id = b.closest('[data-id]')?.dataset.id; if (id) { ui.site = id; store.set('site', id); table(totals()); detail(); } }
});
$('#refresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Updating';
  try {
    const r = await fetch('/api/refresh', { method: 'POST', headers: { 'x-dashboard': '1' } });
    if (r.ok) await load(); else $('#stamp').textContent = (await r.json()).error;
  } catch { $('#stamp').textContent = 'Update failed. Check your connection.'; }
  b.disabled = false; b.textContent = 'Update now';
});
let w = innerWidth;
addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (ui.data) chart(totals()); } });
setInterval(() => { if (!document.hidden) load(); }, 15 * 60_000);
press(); load();
