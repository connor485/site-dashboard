// Reads LinkedIn's own export files. sheets: { name: rows }, where rows are arrays of cells.
// Columns are found by their headings, so it copes with extra columns and with notes above the table.
export function dateOf(v) {
  if (typeof v === 'number' && v > 40000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v ?? '')); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const iso = /^\s*(20\d\d-\d\d-\d\d)/.exec(String(v ?? '')); return iso ? iso[1] : null;
}
const number = v => { if (typeof v === 'number') return v; const n = Number(String(v ?? '').replace(/[,\s]/g, '')); return String(v ?? '').trim() && isFinite(n) ? n : null; };
const tidy = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function readLinkedIn(sheets) {
  const daily = new Map(), posts = new Map();
  const put = (date, metric, value) => { if (date && value != null && value >= 0) daily.set(`${date}|${metric}`, { date, metric, value }); };
  for (const [name, rows] of Object.entries(sheets)) {
    // "Total followers on 12/30/2026:" sits above the table in a profile export.
    for (const r of rows.slice(0, 5)) { const m = /total followers on (\d{1,2}\/\d{1,2}\/\d{4})/.exec(tidy(r[0])); if (m) put(dateOf(m[1]), 'followers', number(r[1])); }
    const at = rows.slice(0, 12).findIndex(r => r.some(c => /^(date|post url|post link)$/.test(tidy(c)))); if (at < 0) continue;
    const head = rows[at].map(tidy), body = rows.slice(at + 1);
    const col = (...tests) => { for (const t of tests) { const i = head.findIndex(h => t.test(h)); if (i >= 0) return i; } return -1; };
    if (col(/^date$/) >= 0) {
      const d = col(/^date$/), visitors = /visitor/i.test(name) || col(/page views/) >= 0, some = (r, list) => { const v = list.filter(i => i >= 0).map(i => number(r[i])).filter(n => n != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
      const take = {
        views: visitors ? [] : [col(/^impressions \(total\)$/, /^impressions$/, /^impressions \(organic\)$/)],
        reach: visitors ? [] : [col(/^unique impressions/, /^members reached$/)],
        clicks: [col(/^clicks \(total\)$/, /^clicks$/, /^clicks \(organic\)$/)],
        visits: [col(/^total page views \(total\)$/, /^total page views$/)],
        new_followers: [col(/^total followers$/, /^new followers$/, /^organic followers$/)],
        engagements: col(/^engagements$/) >= 0 ? [col(/^engagements$/)] : [col(/^reactions \(total\)$/, /^reactions$/, /^reactions \(organic\)$/), col(/^comments \(total\)$/, /^comments$/, /^comments \(organic\)$/), col(/^reposts \(total\)$/, /^reposts$/, /^reposts \(organic\)$/)],
      };
      for (const r of body) { const date = dateOf(r[d]); if (date) for (const [metric, list] of Object.entries(take)) put(date, metric, some(r, list)); }
      continue;
    }
    // Posts. A profile export puts two lists side by side, one ranked by engagements and one by impressions.
    const starts = head.flatMap((h, i) => /^(post url|post link)$/.test(h) ? [i] : []);
    starts.forEach((start, k) => {
      const wide = starts.length > 1, from = wide ? start : 0, to = wide ? starts[k + 1] ?? head.length : head.length;
      const find = (...tests) => { for (const t of tests) for (let i = from; i < to; i++) if (t.test(head[i])) return i; return -1; };
      const c = { date: find(/^post publish(ed)? date$/, /^created date$/, /date/), title: find(/^post title$/), views: find(/^impressions$/, /^impressions \(total\)$/), all: find(/^engagements$/), parts: [find(/^likes$/, /^reactions$/), find(/^comments$/), find(/^reposts$/)].filter(i => i >= 0) };
      for (const r of body) {
        const url = String(r[start] ?? '').trim(), date = dateOf(r[c.date]); if (!/^https:\/\//.test(url) || !date) continue;
        const p = posts.get(url) ?? { url, date, text: '', views: null, engagements: null };
        if (c.title >= 0 && r[c.title]) p.text = String(r[c.title]).slice(0, 300);
        if (c.views >= 0) p.views = number(r[c.views]) ?? p.views;
        if (c.all >= 0) p.engagements = number(r[c.all]) ?? p.engagements;
        else if (c.parts.length) p.engagements = c.parts.reduce((n, i) => n + (number(r[i]) ?? 0), 0);
        posts.set(url, p);
      }
    });
  }
  return { daily: [...daily.values()], posts: [...posts.values()] };
}
let lib;
export async function openFile(file) {
  lib ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/xlsx.js'; s.onload = () => ok(window.XLSX); s.onerror = no; document.head.append(s); });
  const X = await lib, book = X.read(await file.arrayBuffer(), { type: 'array', dense: false });
  return readLinkedIn(Object.fromEntries(book.SheetNames.map(n => [n, X.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: null })])));
}
