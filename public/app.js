import { openFile } from '/linkedin.js';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Number(n).toLocaleString('en-US');
const day = (d, o = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const plural = (n, one, many = one + 's') => `${fmt(n)}\u00a0${n === 1 ? one : many}`;
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const ui = { days: +store.get('days', 30), view: store.get('view', 'total'), site: store.get('site', ''), data: null, only: '', sort: {} };
const page = () => ['social', 'data', 'links'].find(p => location.hash === '#' + p) ?? 'overview';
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
  if (junk > now.real) out.push([`${pct(junk, now.sessions)}% of traffic is noise`, `${fmt(junk)} of ${plural(now.sessions, 'visit')} were bots, from outside the US, from Broomfield, or gone within seconds. They are left out of the real numbers.`]);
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

// Stacked columns: bars = [{ label, title, above, parts: [[name, value, color]] }]
function columns(box, bars, alt) {
  const W = Math.max(280, box.clientWidth), H = 250, L = 36, T = 26, B = 30, slot = (W - L) / bars.length, w = Math.min(58, slot * .62);
  const [step, max] = steps(Math.max(4, ...bars.map(b => b.parts.reduce((n, p) => n + p[1], 0))), 4), Y = v => T + (H - T - B) * (1 - v / max);
  let g = ''; for (let v = 0; v <= max; v += step) g += `<path d="M${L},${Y(v)} H${W}" stroke="${v ? '#e4e9ef' : '#0c2340'}"/><text x="${L - 10}" y="${Y(v) + 5}" text-anchor="end">${fmt(v)}</text>`;
  bars.forEach((b, i) => {
    const x = L + slot * (i + .5); let at = 0;
    for (const [, v, c] of b.parts) if (v) { g += `<rect x="${x - w / 2}" y="${Y(at + v)}" width="${w}" height="${Math.max(1, Y(at) - Y(at + v) - (at ? 2 : 0))}" fill="${c}"/>`; at += v; }
    g += `<text class="end" x="${x}" y="${Y(at) - 8}" text-anchor="middle">${b.above}</text><text x="${x}" y="${H - 6}" text-anchor="middle">${b.label}</text>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}">${g}</svg>`;
  const svg = box.firstChild;
  svg.onpointermove = e => { const b = bars[Math.floor(((e.clientX - svg.getBoundingClientRect().left) * W / svg.clientWidth - L) / slot)]; if (b) tip(e, b.title, b.parts.map(([a, v, c]) => [a, fmt(v), c])); else $('#tip').hidden = true; };
  svg.onpointerleave = () => { $('#tip').hidden = true; };
}
function pair(t) {
  // Equal slices, so no bar looks short only because it covers fewer days.
  const n = ui.days, size = n === 7 ? 1 : n === 30 ? 5 : 10, all = t.days.map((_, i) => ui.data.sites.reduce((k, s) => k + s.series[i].sessions, 0));
  columns($('#mix'), Array.from({ length: n / size | 0 }, (_, k) => {
    const from = k * size, to = from + size - 1, sum = f => { let c = 0; for (let i = from; i <= to; i++) c += f(i); return c; }, real = sum(i => t.days[i].real), noise = Math.max(0, sum(i => all[i]) - real);
    return { label: day(t.days[from].date), title: size > 1 ? `${day(t.days[from].date)} to ${day(t.days[to].date)}` : day(t.days[from].date, { weekday: 'short', month: 'short', day: 'numeric' }), above: real + noise ? `${pct(real, real + noise)}%` : '', parts: [['Real visits', real, '#0c2340'], ['Not counted as real', noise, '#c3ccd8']] };
  }), 'Real visits and noise over time');
  const sites = t.live.filter(s => s.current.real), week = Array.from({ length: 7 }, () => sites.map(() => 0));
  t.days.forEach((d, i) => { const k = (new Date(d.date + 'T12:00:00Z').getUTCDay() + 6) % 7; sites.forEach((s, j) => { week[k][j] += s.series[i].real; }); });
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], sums = week.map(r => r.reduce((a, b) => a + b, 0));
  $('#week-note').innerHTML = sites.length ? `<span class="legend">${sites.map(s => `<span><i class="b" style="--c:${s.color}"></i>${esc(s.name)}</span>`).join('')}</span>` : 'No real visits in this period';
  columns($('#week'), names.map((name, k) => ({ label: name.slice(0, 3), title: name, above: fmt(sums[k]), parts: sites.map((s, j) => [s.name, week[k][j], s.color]) })), 'Real visits by day of the week');
}

function tip(e, date, rows) {
  const t = $('#tip');
  t.innerHTML = `<b>${/^\d{4}-/.test(date) ? day(date, { weekday: 'short', month: 'short', day: 'numeric' }) : esc(date)}</b>` + rows.map(([a, b, c]) => `<div><span class="${c ? 'key' : ''}" style="--c:${c ?? ''}">${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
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
  $('#sites').innerHTML = `<table><thead><tr><th>Site</th><th class="spark">Real visits by day</th><th title="From the US, stayed over 10 seconds, saw a second page or made contact, and did not come from a data center">Real visits</th><th>Change</th><th class="opt">Share</th><th>All traffic</th><th>Started contact</th><th>Leads</th><th>Today</th></tr></thead><tbody>${ui.data.sites.map(row).join('')}</tbody></table>`;
}

const source = s => { const known = WHERE.find(w => `${w[1]} / ${w[2]}` === s); if (known) return known[4] ?? known[0]; const [a, b] = s.split(' / '); return a === '(direct)' ? 'Typed in or unknown' : a === '(not set)' ? 'Unknown' : b === 'organic' ? `${a[0].toUpperCase()}${a.slice(1)} search` : b === 'cpc' ? `${a[0].toUpperCase()}${a.slice(1)} ads` : a; };
const PATHS = { '/': 'Home page', '/estimate': 'Estimate tool: address', '/estimate/use': 'Estimate tool: electricity use', '/estimate/result': 'Estimate tool: price', '/estimate/by-hand': 'Estimate tool: quote by hand' };
const path = p => PATHS[p] ?? p;
function bars(title, rows, empty) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div><h3>${title}</h3>${rows.length ? `<ul class="bars">${rows.map(r => `<li><div><span title="${esc(r.name)}">${esc(r.name)}</span><b>${r.note ? `<small>${r.note}</small>` : ''}${fmt(r.value)}</b></div><i style="--w:${r.value / max * 100}%"></i></li>`).join('')}</ul>` : `<p>${empty}</p>`}</div>`;
}
function detail() {
  const s = ui.data.sites.find(x => x.id === ui.site), el = $('#detail'), c = s.current, none = 'No real visits in this period.';
  el.hidden = !s.hasData; if (el.hidden) return;
  const links = [['Open site', s.url], ['Google Analytics', s.links.ga4], ['Clarity recordings', s.links.clarity]].filter(l => l[1]);
  const funnel = [['All traffic', c.sessions], ['Real visits', c.real, c.sessions && `${pct(c.real, c.sessions)}% of traffic`], ...(s.steps.length ? s.steps.map(x => [x.label, x.value]) : [['Started contact', c.intent]]), ['Leads', c.leads]].map(([name, value, note]) => ({ name, value, note }));
  el.innerHTML = `<div class="dh"><h2>${esc(s.name)}</h2>${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`).join('')}</div>
    <div class="cols">${bars('From visit to lead', funnel, '')}${bars('Where real visits came from', s.sources.map(x => ({ ...x, name: source(x.name) })), none)}${bars('Pages real visitors saw', s.pages.map(x => ({ ...x, name: path(x.name) })), none)}</div>${socialLine(s)}`;
}

// The Social tab: Facebook and Instagram arrive by themselves, LinkedIn from its export files.
const REACT = ['reaction, comment or share', 'reactions, comments and shares'];
const some = (v, was) => v == null ? '<span class="none">Not shared</span>' : `${fmt(v)}${was != null ? `<small>${change(v, was)}</small>` : ''}`;
function socialLine(s) {
  const mine = (ui.data.social ?? []).filter(a => a.site === s.id && a.hasData); if (!mine.length) return '';
  return `<div class="nest"><h3>Social</h3><a href="#social">See all social</a><ul>${mine.map(a => `<li><b>${esc(a.label)}</b>${[a.followers != null && plural(a.followers, 'follower'), a.current.views != null && plural(a.current.views, 'view'), a.current.engagements != null && plural(a.current.engagements, ...REACT), `${plural(a.visits.real, 'real visit')} sent to the site`].filter(Boolean).join('; ')}</li>`).join('')}</ul></div>`;
}
const waiting = a => a.how === 'upload' ? 'No LinkedIn file added yet.' : a.state === 'waiting' ? 'Waiting for the Meta key. Numbers appear after the first update.' : a.message;
function social() {
  const all = ui.data.social, n = ui.days, on = all.filter(a => a.hasData), size = n === 7 ? 1 : n === 30 ? 5 : 10;
  const top = on.flatMap(a => a.posts.map(p => ({ ...p, a }))).sort((x, y) => (y.engagements ?? 0) - (x.engagements ?? 0))[0];
  const sum = f => on.reduce((t, a) => t + (a.current[f] ?? 0), 0), sent = all.reduce((t, a) => t + a.visits.real, 0);
  const said = Object.fromEntries(all.map(a => [a.id, $(`#s-${a.id}`)?.dataset.said ? $(`#s-${a.id}`).textContent : '']));
  const row = a => `<tr><td><span class="key" style="--c:${a.color}"><b>${esc(a.label)}</b></span><small>${esc(a.siteName)}</small></td>` + (a.hasData
    ? `<td>${a.followers == null ? '<span class="none">Not shared</span>' : fmt(a.followers)}${a.gained != null ? `<small>${a.gained ? `${a.gained > 0 ? '+' : '\u2212'}${fmt(Math.abs(a.gained))} in ${n} days` : 'No change'}</small>` : ''}</td><td>${some(a.current.views, a.previous.views)}</td><td>${some(a.current.reach, a.previous.reach)}</td><td>${some(a.current.engagements, a.previous.engagements)}</td><td>${fmt(a.visits.real)}<small>${fmt(a.visits.all)} in all</small></td><td>${a.through ? day(a.through) : a.updatedAt ? new Date(a.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}</td></tr>`
    : `<td colspan="6" class="none wrap-ok">${esc(waiting(a))}</td></tr>`);
  const post = p => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.text.split('\n')[0].slice(0, 110) || `Post from ${day(p.date)}`)}</a><span>${[day(p.date), p.views != null && plural(p.views, 'view'), plural(p.engagements ?? 0, ...REACT)].filter(Boolean).join('; ')}</span></li>`;
  const how = a => a.id === 'sp-linkedin' ? 'On your LinkedIn page as admin, open Analytics, then use Export on the Content, Visitors and Followers tabs. Add all three files at once.' : 'On LinkedIn, open your post analytics, choose a date range and click Export.';
  const panel = a => `<section><h2><span class="key" style="--c:${a.color}">${esc(a.label)}</span></h2><p>${esc(a.siteName)}. <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Open on ${a.network}</a></p>
    ${a.state !== 'ok' && a.hasData ? `<p class="alert">${esc(a.message)}</p>` : ''}${a.note ? `<p>${esc(a.note)}</p>` : ''}
    ${a.current.views ? `<h3>Views</h3><div data-chart="${a.id}"></div>` : ''}
    ${a.hasData ? `<h3>Best posts</h3>${a.posts.length ? `<ol class="posts">${a.posts.map(post).join('')}</ol>` : `<p>No posts in the last ${n} days.</p>`}` : a.how === 'meta' ? `<p>${esc(waiting(a))}</p>` : ''}
    ${a.how === 'upload' ? `<div class="drop"><label for="f-${a.id}">Add LinkedIn export files</label><input id="f-${a.id}" type="file" accept=".xls,.xlsx" multiple data-upload="${a.id}"><p role="status" id="s-${a.id}" ${said[a.id] ? 'data-said="1"' : ''}>${esc(said[a.id] || how(a))}</p></div>` : ''}</section>`;
  $('#social').innerHTML = `<h1>${on.length ? `${plural(sum('views'), 'social view')}, ${plural(sent, 'real visit')} to your sites` : 'Social accounts'}</h1>
    <p class="intro">${on.length ? `${plural(sum('engagements'), ...REACT)} in the last ${n} days.${top?.engagements ? ` The best post was on your ${esc(top.a.label)}.` : ''}` : 'Facebook and Instagram fill in once the Meta key is added. LinkedIn fills in from its export files.'}</p>
    <section class="grid accounts"><h2>Accounts</h2><div class="scroll" tabindex="0" role="region" aria-label="Accounts"><table><thead><tr><th>Account</th><th>Followers</th><th>Views</th><th title="Each day's unique viewers, added up">Daily reach</th><th title="Reactions, comments and shares">Engagement</th><th>Real visits sent</th><th>Data through</th></tr></thead><tbody>${all.map(row).join('')}</tbody></table></div></section>
    <div class="pair">${all.map(panel).join('')}</div>`;
  for (const a of all) {
    const box = document.querySelector(`[data-chart="${a.id}"]`); if (!box) continue;
    columns(box, Array.from({ length: n / size | 0 }, (_, k) => { const s = a.series.slice(k * size, k * size + size), v = s.reduce((t, d) => t + (d.views ?? 0), 0); return { label: day(s[0].date), title: size > 1 ? `${day(s[0].date)} to ${day(s.at(-1).date)}` : day(s[0].date), above: fmt(v), parts: [['Views', v, a.color]] }; }), `${a.label} views`);
  }
}
async function upload(input) {
  const id = input.dataset.upload, files = [...input.files], say = t => { const s = $(`#s-${id}`); s.textContent = t; s.dataset.said = '1'; }; if (!files.length) return;
  say('Reading');
  try {
    const got = { account: id, daily: [], posts: [] }, empty = [];
    for (const f of files) { const r = await openFile(f); if (!r.daily.length && !r.posts.length) empty.push(f.name); got.daily.push(...r.daily); got.posts.push(...r.posts); }
    if (!got.daily.length && !got.posts.length) return say(`No LinkedIn numbers found in ${empty.join(', ')}. Use the file LinkedIn makes when you click Export.`);
    const res = await fetch('/api/social', { method: 'POST', headers: { 'content-type': 'application/json', 'x-dashboard': '1' }, body: JSON.stringify(got) }), out = await res.json();
    if (!res.ok) return say(out.error);
    await load(); const dates = got.daily.map(d => d.date).sort();
    say(`Added ${plural(out.days, 'day')}${dates.length ? ` (${day(dates[0])} to ${day(dates.at(-1))})` : ''} and ${plural(out.posts, 'post')}.${empty.length ? ` Nothing usable in ${empty.join(', ')}.` : ''}`);
  } catch { say('That file could not be read. Use the .xls or .xlsx file LinkedIn makes when you click Export.'); }
}
document.addEventListener('change', e => { if (e.target.dataset?.upload) upload(e.target); });

// The Links tab. [name on screen, utm_source, utm_medium, default campaign, group name in reports]
const WHERE = [['LinkedIn post', 'linkedin', 'social', 'post', 'LinkedIn'], ['LinkedIn profile', 'linkedin', 'social', 'profile', 'LinkedIn'], ['LinkedIn message', 'linkedin', 'social', 'message', 'LinkedIn'], ['Outreach email', 'outreach', 'email', 'outreach'], ['Email signature', 'signature', 'email', 'signature'], ['Newsletter', 'newsletter', 'email', 'newsletter'], ['Facebook post', 'facebook', 'social', 'post', 'Facebook'], ['Proposal or PDF', 'proposal', 'document', 'proposal'], ['QR code or print', 'print', 'qr', 'print']];
const slug = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function tag(site, path, where, campaign) {
  const u = new URL('/' + path.trim().replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, ''), site.url);
  u.searchParams.set('utm_source', where[1]); u.searchParams.set('utm_medium', where[2]); u.searchParams.set('utm_campaign', slug(campaign) || where[3]);
  return u.href;
}
async function copy(text, b) {
  const was = b.textContent;
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy it by hand'; }
  setTimeout(() => { b.textContent = was; }, 1800);
}
function made() {
  const f = $('#maker'), site = ui.data.sites.find(s => s.id === f.site.value), url = tag(site, f.path.value, WHERE[f.where.value], f.campaign.value);
  $('#made').textContent = url; return url;
}
function links() {
  const f = $('#maker'), sites = ui.data.sites;
  if (!f.site.options.length) {
    f.site.innerHTML = sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join(''); f.where.innerHTML = WHERE.map((w, i) => `<option value="${i}">${w[0]}</option>`).join('');
    const paths = () => { const s = sites.find(s => s.id === f.site.value); $('#paths').innerHTML = (s.mix?.page ?? []).filter(p => !/[?(]/.test(p.name)).map(p => `<option value="${esc(p.name)}">`).join(''); };
    f.addEventListener('input', e => { if (e.target === f.site) { f.path.value = '/'; paths(); } made(); });
    f.addEventListener('submit', e => { e.preventDefault(); copy(made(), f.querySelector('.solid')); }); paths();
  }
  $('#ready').innerHTML = sites.map(s => `<h3 class="key" style="--c:${s.color}">${esc(s.name)}</h3><ul>${[1, 4].map(i => `<li><span>${WHERE[i][0]}</span><button data-copy="${esc(tag(s, '/', WHERE[i], ''))}">Copy link</button></li>`).join('')}</ul>`).join('');
  made(); worked();
}
function worked() {
  const rows = ui.data.sites.flatMap(s => s.tagged.map(t => { const [from, name] = t.name.split('|'); return { ...t, s, from: source(from), name }; }));
  $('#worked').innerHTML = rows.length ? grid('tagged', `Results, last ${ui.days} days`, rows, [['Used in', r => r.from, r => `<td>${esc(r.from)}</td>`], ['Name', r => r.name, r => `<td class="l">${esc(r.name)}</td>`, 'l'], ['Real visits', r => r.real, r => `<td class="b">${num(r.real)}</td>`], ['All visits', r => r.all, r => `<td>${num(r.all)}</td>`], ['Share real', r => r.real / r.all, r => `<td>${share(r.real, r.all)}</td>`], ['Site', r => r.s.name, r => `<td><span class="key" style="--c:${r.s.color}">${esc(r.s.name)}</span></td>`]], { c: 2, up: false })
    : `<section class="grid tagged"><h2>Results, last ${ui.days} days</h2><p>No visits from tagged links yet. Once someone clicks one, it appears here the next day.</p></section>`;
}

// The Data tab: every number behind the overview, for all sites or one.
const share = (a, b) => b ? `${pct(a, b)}%` : '\u2013', num = n => n ? fmt(n) : '<span class="z">0</span>';
const heat = (v, max) => v ? `style="background:rgba(31,95,174,${(.06 + .36 * v / max).toFixed(2)})"` : '';
// A count under 10 to start with shows the plain difference, because its percentage would mislead.
function delta(now, was, kind) {
  if (kind && !was) return '<span class="z">\u2013</span>';
  const plain = kind === 'points' || !kind && was < 10, d = +(plain ? now - was : (now - was) / was * 100).toFixed(kind === 'points' ? 1 : 0);
  return d ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '\u2212'}${fmt(Math.abs(d))}${kind === 'points' ? ' pts' : plain ? '' : '%'}</span>` : '<span class="z">0</span>';
}
// cols: [heading, value for sorting, cell html, class]. Click a heading to sort.
function grid(key, title, rows, cols, start, note = '') {
  const s = ui.sort[key] ?? start, val = cols[s.c][1], sorted = [...rows].sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * (s.up ? 1 : -1); });
  return `<section class="grid ${key}"><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}<div class="scroll" tabindex="0" role="region" aria-label="${title}"><table><thead><tr>${cols.map((c, i) => `<th class="${c[3] ?? ''}" ${s.c === i ? `aria-sort="${s.up ? 'ascending' : 'descending'}"` : ''}><button data-sort="${key}:${i}">${c[0]}</button></th>`).join('')}</tr></thead><tbody>${sorted.length ? sorted.map(r => `<tr>${cols.map(c => c[2](r)).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="none">Nothing recorded in this period</td></tr>`}</tbody></table></div></section>`;
}
function dense(focus) {
  const all = ui.data.sites, sites = all.filter(s => !ui.only || s.id === ui.only), n = ui.days, td = (v, c = '', x = '') => `<td class="${c}" ${x}>${v}</td>`;
  const dot = s => `<span class="key" style="--c:${s.color}">${esc(s.name)}</span>`;

  const add = k => all.reduce((o, s) => { for (const f in s[k]) o[f] = (o[f] ?? 0) + s[k][f]; return o; }, {});
  const sets = [{ name: 'All sites', current: add('current'), previous: add('previous') }, ...all], ratio = (a, b, m = 100) => x => x[b] ? (x[a] ?? 0) / x[b] * m : 0;
  const one = v => v ? v.toFixed(1) : '0', rows = [['Real visits', x => x.real, fmt], ['All visits', x => x.sessions, fmt], ['Share real', ratio('real', 'sessions'), v => one(v) + '%', 'points'], ['Visitors', x => x.users, fmt], ['Page views', x => x.views, fmt], ['Pages per visit', ratio('views', 'sessions', 1), v => v.toFixed(2), 'ratio'],
    ['Engaged visits', x => x.engaged, fmt], ['Started contact', x => x.intent ?? 0, fmt], ['Leads', x => x.leads, fmt], ['Leads per real visit', ratio('leads', 'real'), v => one(v) + '%', 'points']];
  const matrix = `<section class="grid matrix"><h2>Every metric, this period and the ${n} days before</h2><div class="scroll" tabindex="0" role="region" aria-label="Every metric"><table><thead><tr><th rowspan="2">Metric</th>${sets.map((s, i) => `<th colspan="3" class="g">${i ? dot(s) : 'All sites'}</th>`).join('')}</tr><tr>${sets.map(() => '<th class="g">Now</th><th>Before</th><th>Change</th>').join('')}</tr></thead><tbody>${rows.map(([name, f, show, kind]) => `<tr><td>${name}</td>${sets.map(s => { const a = f(s.current), b = f(s.previous); return td(show(a), 'g b') + td(show(b), 'soft') + td(delta(a, b, kind)); }).join('')}</tr>`).join('')}</tbody></table></div></section>`;

  const days = sites[0].series.map((d, i) => ({ date: d.date, by: sites.map(s => s.series[i]), was: sites.reduce((t, s) => t + s.before[i].real, 0), ...Object.fromEntries(['real', 'sessions', 'users', 'views', 'intent', 'leads'].map(f => [f, sites.reduce((t, s) => t + s.series[i][f], 0)])) }));
  const top = f => Math.max(1, ...days.map(f));
  const ledger = grid('ledger', 'Day by day', days, [
    ['Date', d => d.date, d => td(day(d.date, { weekday: 'short', month: 'short', day: 'numeric' }))],
    ...(sites.length > 1 ? sites.map((s, k) => [dot(s), d => d.by[k].real, d => td(num(d.by[k].real), '', heat(d.by[k].real, top(d => Math.max(...d.by.map(x => x.real)))))]) : []),
    ['Real visits', d => d.real, d => td(num(d.real), 'b', sites.length > 1 ? '' : heat(d.real, top(d => d.real)))], ['Before', d => d.was, d => td(num(d.was), 'soft')],
    ['All visits', d => d.sessions, d => td(num(d.sessions))], ['Share real', d => d.sessions ? d.real / d.sessions : -1, d => td(share(d.real, d.sessions))],
    ['Visitors', d => d.users, d => td(num(d.users))], ['Page views', d => d.views, d => td(num(d.views))], ['Contact', d => d.intent, d => td(num(d.intent))], ['Leads', d => d.leads, d => td(num(d.leads), d.leads ? 'b' : '')],
  ], { c: 0, up: false });

  const merge = k => { const m = new Map(); for (const s of sites) for (const r of s.mix?.[k] ?? []) { const o = m.get(r.name) ?? { name: r.name, all: 0, real: 0, by: {} }; o.all += r.all; o.real += r.real; o.by[s.id] = r.real; m.set(r.name, o); } return [...m.values()]; };
  const tail = [['Real', r => r.real, r => td(num(r.real), 'b')], ['All', r => r.all, r => td(num(r.all))], ['Share real', r => r.all ? r.real / r.all : 0, r => td(share(r.real, r.all))]], first = { c: 1, up: false };
  const label = (h, f) => [h, r => f(r.name).toLowerCase(), r => `<td title="${esc(f(r.name))}"><span>${esc(f(r.name))}</span></td>`];
  const known = s => /^\(not set\)$|^$/.test(s) ? 'Unknown' : s;
  const pages = sites.flatMap(s => (s.mix?.page ?? []).map(r => ({ ...r, s })));
  const contact = sites.flatMap(s => s.events.map(e => ({ ...e, s })));

  const hours = Array.from({ length: 168 }, (_, i) => sites.reduce((t, s) => t + (s.hours?.[i] ?? 0), 0)), hot = Math.max(1, ...hours), names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const clock = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const when = `<section class="grid when"><h2>When real visits happen</h2><p>A visit that runs past the hour counts in both hours, so this can add up to slightly more than the total.</p><div class="scroll" tabindex="0" role="region" aria-label="Real visits by weekday and hour"><table><thead><tr><th>Day</th>${Array.from({ length: 24 }, (_, h) => `<th>${h % 3 ? '' : clock(h)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${[1, 2, 3, 4, 5, 6, 0].map(d => { const r = hours.slice(d * 24, d * 24 + 24); return `<tr><td>${names[d]}</td>${r.map((v, h) => `<td class="h" title="${names[d]} ${clock(h)}: ${plural(v, 'real visit')}" ${heat(v, hot)}>${v || ''}</td>`).join('')}<td class="b">${num(r.reduce((a, b) => a + b, 0))}</td></tr>`; }).join('')}</tbody></table></div></section>`;

  const keep = document.querySelector('.ledger .scroll')?.scrollTop ?? 0;
  $('#data').innerHTML = `${matrix}
    <div class="filter" role="group" aria-label="Show data for"><span>Below, show</span><button data-only="" aria-pressed="${!ui.only}">All sites</button>${all.map(s => `<button data-only="${s.id}" aria-pressed="${ui.only === s.id}">${esc(s.name)}</button>`).join('')}</div>
    ${ledger}${when}
    <div class="two">${grid('source', 'Traffic sources', merge('source'), [label('Source', source), ...tail], first)}${grid('city', 'Cities', merge('city'), [label('City', known), ...tail], first, 'Only US cities count as real. Broomfield is left out, except for Forty North, because those visits are most likely yours. Boardman, The Dalles, Council Bluffs and Ashburn are data centers.')}</div>
    <div class="two">${grid('page', 'Pages', pages, [label('Page', path), ...tail, ...(sites.length > 1 ? [['Site', r => r.s.name, r => td(dot(r.s))]] : [])], first)}
    <div>${grid('device', 'Devices', merge('device'), [label('Device', s => s ? s[0].toUpperCase() + s.slice(1) : 'Unknown'), ...tail], first)}${grid('contact', 'Contact and leads', contact, [['Action', r => r.label, r => td(esc(r.label))], ['Count', r => r.value, r => td(fmt(r.value), 'b')], ['Site', r => r.s.name, r => td(dot(r.s))]], first)}</div></div>`;
  document.querySelector('.ledger .scroll').scrollTop = keep;
  if (focus) document.querySelector(`[data-sort="${focus}"]`)?.focus({ preventScroll: true });
}

function alerts() {
  $('#alerts').innerHTML = ui.data.sites.filter(s => s.state !== 'ok').map(s => `<div class="alert ${s.state === 'setup' ? '' : 'broken'}"><b>${esc(s.name)}:</b> ${esc(s.message)}</div>`).join('');
}
function messages() {
  const all = ui.data.messages ?? [];
  $('#messages').innerHTML = all.length ? `<h2>Latest messages</h2>${all.map(m => `<details style="--c:${m.color ?? 'var(--soft)'}"><summary><span class="key"><b>${esc(m.name)}</b>${m.company ? `, ${esc(m.company)}` : ''}</span><span>${esc(m.site)}, ${new Date(m.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></summary><p>${esc(m.body)}</p><a href="mailto:${encodeURIComponent(m.email)}">Email ${esc(m.email)}</a>${m.emailed ? '' : '<p class="warn">The email alert for this one did not send.</p>'}</details>`).join('')}` : '';
}

const press = () => { document.querySelectorAll('nav a').forEach(a => a.hash === '#' + page() ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); for (const k of ['days', 'view']) document.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === String(ui[k]))); };
function skipLinks() {
  $('#skip').innerHTML = `<b>Leave your own visits out.</b> Open each link once in every browser you use, including your phone: ${ui.data.sites.map(s => `<a href="${esc(s.url)}?skipme=1" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>`).join(', ')}.`;
}
function draw() {
  press(); if (!ui.data) return;
  const t = totals(), at = page();
  $('#body').hidden = $('#lead').hidden = at !== 'overview'; $('#data').hidden = at !== 'data'; $('#links').hidden = at !== 'links'; $('#social').hidden = at !== 'social'; document.body.classList.toggle('dense', at === 'data');
  lead(t); if (at === 'data') return dense(); if (at === 'links') return links(); if (at === 'social') return social();
  alerts(); kpis(t); chart(t); pair(t); notes(t); table(t); detail(); messages(); skipLinks();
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
  if ('only' in b.dataset) { ui.only = b.dataset.only; return dense(); }
  if (b.dataset.sort) { const [k, c] = b.dataset.sort.split(':'), now = ui.sort[k]; ui.sort[k] = { c: +c, up: now?.c === +c ? !now.up : +c === 0 }; return page() === 'links' ? worked() : dense(b.dataset.sort); }
  if (b.dataset.copy) return copy(b.dataset.copy, b);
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
addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (ui.data && ['overview', 'social'].includes(page())) draw(); } });
addEventListener('hashchange', () => { scrollTo(0, 0); draw(); });
setInterval(() => { if (!document.hidden) load(); }, 15 * 60_000);
press(); load();
