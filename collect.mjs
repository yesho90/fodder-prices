// Records price changes of special cards (and regular 84+ cards) from the public fut.gg price files.
// Output: <dir>/meta.json and <dir>/days/YYYY-MM-DD.json (UTC days).
//
// Day file: { v, day, t0, bt, checks, base, c }
//   t0      – start of the day (minutes since 1970, UTC)
//   checks  – when prices were checked (minutes since t0)
//   base    – prices at the start of the day { id: price }, valid from minute bt (0 = not on the market)
//   c       – changes { id: [minute, price, minute, price, …] }
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const GAME = process.env.GAME || '27';
const PLATFORM = process.env.PLATFORM || 'pc';
const CDN = process.env.CDN || 'https://r2.fut.gg';
const KEEP_DAYS = 31;
const MAX_GAP_MIN = 60; // a failed reading is reported as an error only when there was no good one for this long
const dir = process.argv[2] || 'data';
const now = Number(process.env.NOW_MS) || Date.now();

async function json(url) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'fodder-prices (github actions)' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) { err = e; await new Promise((res) => setTimeout(res, 2000 * (i + 1))); }
  }
  throw err;
}
const read = async (p) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const dayName = (min) => new Date(min * 60e3).toISOString().slice(0, 10);

const nowMin = Math.floor(now / 60e3);
const t0 = Math.floor(nowMin / 1440) * 1440;
const day = dayName(t0);
await mkdir(join(dir, 'days'), { recursive: true });
const files = (await readdir(join(dir, 'days'))).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort();

const meta = (await read(join(dir, 'meta.json'))) || {};
const kDyn = `player-prices-${PLATFORM}-dyn`;
async function load() {
  const man = await json(`${CDN}/${GAME}/manifest.json?t=${Date.now()}`);
  for (const k of ['player-prices-index', kDyn, 'streamlined-pool']) if (!man[k]) throw new Error(`"${k}" is missing from the manifest`);
  const file = (k) => json(`${CDN}/${GAME}/${k}.v1.${man[k]}.json`);
  const version = `${man['player-prices-index']}|${man[kDyn]}`;
  if (meta.version === version && files.includes(`${day}.json`)) return { man, version };
  // the card list is needed only to recognize new cards, so a reading works without it
  const [ix, dyn, pool] = await Promise.all([file('player-prices-index'), file(kDyn), file('streamlined-pool').catch((e) => { console.log(`::warning::Reading without the card list: ${e.message}`); return null; })]);
  if (dyn.p.length !== ix.d.length + 1) throw new Error(`price files do not match: ${ix.d.length + 1}/${dyn.p.length}`);
  if (!pool && !files.length) throw new Error('the first reading needs the card list');
  return { man, version, ix, dyn, pool };
}
let data;
try {
  // the second try reads the manifest again: it may have pointed to a file that was just being replaced
  data = await load().catch((e) => { console.log(`Reading failed (${e.message}), trying again`); return load(); });
} catch (e) {
  const gap = nowMin - (meta.updated || 0);
  if (gap > MAX_GAP_MIN) throw e;
  console.log(`::warning::Skipped, fut.gg did not give the prices: ${e.message}. Last good reading ${gap} min ago.`);
  process.exit(0); // nothing was changed in the recorded data
}
const { man, version, ix, dyn, pool } = data;

let cur = await read(join(dir, 'days', `${day}.json`));
if (!cur) {
  // new day: starting prices = the state at the end of the last recorded day
  const lastFile = files.filter((f) => f < `${day}.json`).pop();
  const prev = lastFile ? await read(join(dir, 'days', lastFile)) : null;
  const base = {};
  if (prev) {
    Object.assign(base, prev.base);
    for (const [id, a] of Object.entries(prev.c)) base[id] = a[a.length - 1];
  }
  cur = { v: 1, day, t0, bt: prev ? 0 : nowMin - t0, checks: [], base, c: {}, fresh: !prev };
}

let changed = 0;
if (ix) {
  const n = ix.d.length + 1;
  const samePool = !!pool && pool.id0 === ix.id0 && pool.n === n;
  const known = (id) => id in cur.base || id in cur.c;
  const pub = man._published_at?.[kDyn] ? Math.floor(man._published_at[kDyn] / 60) : nowMin;
  const at = Math.max(0, Math.min(pub, nowMin) - t0);
  let id = ix.id0;
  for (let i = 0; i < n; i++) {
    if (i) id += ix.d[i - 1];
    // special cards (rarity > 1) and regular 84+; while the card list is missing or out of sync – only known cards
    const want = samePool ? pool.r[i] > 1 || pool.o[i] >= 84 : known(id);
    if (!want) continue;
    const p = dyn.p[i] > 0 ? Math.round(dyn.p[i]) : 0;
    if (cur.fresh) { cur.base[id] = p; continue; }
    const a = cur.c[id];
    const last = a ? a[a.length - 1] : cur.base[id];
    if (last === p || (last === undefined && !p)) continue;
    const m = a ? Math.max(at, a[a.length - 2] + 1) : at;
    (cur.c[id] ||= []).push(m, p);
    changed++;
  }
}
delete cur.fresh;
if (cur.checks[cur.checks.length - 1] !== nowMin - t0) cur.checks.push(nowMin - t0);
await writeFile(join(dir, 'days', `${day}.json`), JSON.stringify(cur));

const oldest = dayName(t0 - KEEP_DAYS * 1440);
const days = [];
for (const f of new Set([...files, `${day}.json`])) {
  if (f.slice(0, 10) < oldest) await unlink(join(dir, 'days', f));
  else days.push(f.slice(0, 10));
}
// without the card list the version is not saved, so the next reading takes the same prices again and adds new cards
await writeFile(join(dir, 'meta.json'), JSON.stringify({ v: 1, game: GAME, platform: PLATFORM, updated: nowMin, version: ix && !pool ? null : version, days: days.sort() }));
console.log(`${new Date(now).toISOString()} · cards: ${Object.keys(cur.base).length} · changes: ${changed} · checks today: ${cur.checks.length}`);
