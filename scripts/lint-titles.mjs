#!/usr/bin/env node
// Title quality lint for the achievement catalog.
//
//   node scripts/lint-titles.mjs            # report; fail only on hard errors
//   node scripts/lint-titles.mjs --strict   # also fail on warnings
//
// Four checks, each catching a different kind of repetition:
//
//   1. DUPLICATES   - same (normalised) title twice. Exact, deterministic. ERROR.
//                     Versions of one exam (linked by `supersedes`, e.g. SAP-C02
//                     and SAP-C03) are one certification and may share a title.
//
//   2. SHARED ENDINGS - many titles ending in the same word ("...Whisperer").
//                       DATA-DRIVEN: counts every ending, so a brand-new gimmick
//                       suffix is found automatically (no hand-kept list). Generic
//                       domain words, English glue, and years are excluded. A
//                       cluster needs FORMULA_WARN to matter, because two titles
//                       sharing one ending word is usually coincidence, not a
//                       formula. Genuine *pairs* are caught by check 4 instead.
//
//   3. CATCHPHRASES - franchise templates not at the end ("There Is No ...",
//                     "I Am the ...", "SELECT * FROM ..."). Curated regex list.
//
//   4. NEAR-DUPLICATES - the answer to "what about just TWO similar titles?".
//                     A lightweight local embedding (bag of words + character
//                     trigrams) with cosine similarity flags ANY pair that is
//                     genuinely close ("Ship It, Safely" vs "Ship It Safely or
//                     Don't Ship It"), which a count-based check never sees.
//                     Intentional series (streaks, superbadges, and titles that
//                     differ only by a number/year) are exempt. Swap vectorise()
//                     for a real embeddings API to also catch synonym-level twins
//                     that share no words; the math downstream is identical.
//
// Thresholds: a group of >= *_WARN warns; > *_CEIL errors (an egregious pile-up
// blocks CI, a small legit cluster only nags). --strict fails on warnings too.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'achievements';
const STRICT = process.argv.includes('--strict');

const FORMULA_WARN = 4;   // shared-ending / catchphrase group size to warn
const FORMULA_CEIL = 7;   // ...to error
const SIM_WARN = 0.55;    // cosine similarity for a near-duplicate pair
const SERIES_EXEMPT = new Set(['streaks', 'salesforce-superbadges']);

const IGNORE = new Set([
  'the','a','an','of','to','in','on','at','for','and','or','but','is','it','its',
  'as','be','by','with','you','your','my','me','i','we','us','no','not','now','up',
  'down','out','all','here','there','this','that','them','one','two','do','so','if',
  'has','have','are','was','who','what','how','edition',
  'cloud','data','ai','ml','network','networking','security','server','admin',
  'engineer','developer','kubernetes','azure','aws','gcp','google','microsoft',
  'oracle','salesforce','certified','badge','badges','platform','cluster','pod',
  'agent','api','ops','devops','sql',
]);

const CATCHPHRASES = [
  ['"There Is No ..." (Matrix)',    /\bthere is no\b/i],
  ['"I Am the ..."',                /^i am the\b/i],
  ['"SELECT * FROM ..."',           /select \* from/i],
  ['"... to Rule Them All" (LotR)', /to rule them all/i],
  ['"... Must Flow" (Dune)',        /must flow/i],
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.yaml')) out.push(p);
  }
  return out;
}
function meta(file) {
  let title = null, category = null, slug = null, supersedes = null, inSupersedes = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    let m = line.match(/^title:\s*(.+?)\s*$/);
    if (m && title === null) title = m[1].replace(/^["']|["']$/g, '').trim();
    m = line.match(/^category:\s*(.+?)\s*$/);
    if (m) category = m[1].trim();
    m = line.match(/^slug:\s*(.+?)\s*$/);
    if (m) slug = m[1].replace(/^["']|["']$/g, '').trim();
    if (/^supersedes:\s*$/.test(line)) { inSupersedes = true; continue; }
    if (inSupersedes) {
      m = line.match(/^\s+slug:\s*(.+?)\s*$/);
      if (m) supersedes = m[1].replace(/^["']|["']$/g, '').trim();
      if (!/^\s/.test(line)) inSupersedes = false;
    }
  }
  return { file, title, category, slug, supersedes };
}

const items = walk(ROOT).map(meta).filter((x) => x.title);

// Exam versions: every slug maps to the oldest version it descends from, so
// SAP-C02 and SAP-C03 count as one certification below.
const parentOf = new Map(items.filter((x) => x.supersedes).map((x) => [x.slug, x.supersedes]));
const lineageOf = (slug) => {
  const seen = new Set();
  let at = slug;
  while (parentOf.has(at) && !seen.has(at)) { seen.add(at); at = parentOf.get(at); }
  return at;
};
const sameCert = (a, b) => a.slug && b.slug && lineageOf(a.slug) === lineageOf(b.slug);
const wordsOf = (t) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);

let errors = 0, warnings = 0;
const report = (hard, label, lines) => {
  if (hard) errors++; else warnings++;
  console.error(`\n[${hard ? 'ERROR' : 'warn '}] ${label}:`);
  for (const l of lines) console.error(`      ${l}`);
};

// --- 0: Salesforce superbadge title formatting ------------------------------
// Keep the display title compact. The official credential name belongs in certName.
for (const it of items) {
  if (it.category === 'salesforce-superbadges' && /^superbadge\s*:/i.test(it.title)) {
    report(true, 'SUPERBADGE PREFIX IN DISPLAY TITLE', [`${it.file}: ${it.title}`]);
  }
}

// --- 1: duplicates --------------------------------------------------------
const byNorm = new Map();
for (const it of items) {
  const k = wordsOf(it.title).join(' ');
  if (!byNorm.has(k)) byNorm.set(k, []);
  byNorm.get(k).push(it);
}
for (const g of byNorm.values()) {
  if (g.length > 1 && !g.every((x) => sameCert(x, g[0]))) report(true, `DUPLICATE TITLE "${g[0].title}"`, g.map((x) => x.file));
}

// --- 2: shared endings (data-driven) -------------------------------------
const ends = new Map();
const endSeen = new Set();
for (const it of items) {
  const cert = it.slug ? lineageOf(it.slug) : it.file;
  if (endSeen.has(cert)) continue; // one title per certification
  endSeen.add(cert);
  const w = wordsOf(it.title);
  const last = w[w.length - 1];
  if (last && !IGNORE.has(last) && !/^\d+$/.test(last)) {
    if (!ends.has(last)) ends.set(last, []);
    ends.get(last).push(it.title);
  }
}
for (const [word, titles] of [...ends].sort((a, b) => b[1].length - a[1].length)) {
  if (titles.length >= FORMULA_WARN) report(titles.length > FORMULA_CEIL, `shared ending "...${word}" (${titles.length})`, titles);
}

// --- 3: catchphrases ------------------------------------------------------
for (const [label, rx] of CATCHPHRASES) {
  const hits = items.filter((it) => rx.test(it.title)).map((it) => it.title);
  if (hits.length >= FORMULA_WARN) report(hits.length > FORMULA_CEIL, `catchphrase ${label} (${hits.length})`, hits);
}

// --- 4: near-duplicate pairs (local embedding cosine) --------------------
function vectorise(t) {
  const s = t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ');
  const f = new Set();
  for (const w of s.split(/\s+/).filter((x) => x && !IGNORE.has(x))) f.add('w:' + w);
  const sq = s.replace(/\s+/g, ' ');
  for (let i = 0; i < sq.length - 2; i++) f.add('c:' + sq.slice(i, i + 3));
  return f;
}
const cosine = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.sqrt(a.size * b.size); };
const noNum = (t) => t.toLowerCase().replace(/[0-9]+/g, '#').replace(/[^a-z# ]+/g, ' ').replace(/\s+/g, ' ').trim();
const vecs = items.map((x) => vectorise(x.title));
const nearDups = [];
for (let i = 0; i < items.length; i++) {
  for (let j = i + 1; j < items.length; j++) {
    if (SERIES_EXEMPT.has(items[i].category) || SERIES_EXEMPT.has(items[j].category)) continue;
    if (noNum(items[i].title) === noNum(items[j].title)) continue; // series differing only by a number
    if (sameCert(items[i], items[j])) continue; // versions of one exam
    const s = cosine(vecs[i], vecs[j]);
    if (s >= SIM_WARN) nearDups.push([s, items[i].title, items[j].title]);
  }
}
nearDups.sort((a, b) => b[0] - a[0]);
if (nearDups.length) {
  warnings++;
  console.error(`\n[warn ] near-duplicate pairs (cosine >= ${SIM_WARN}): ${nearDups.length}`);
  for (const [s, a, b] of nearDups) console.error(`      ${s.toFixed(2)}  "${a}"  ~  "${b}"`);
}

// --- verdict --------------------------------------------------------------
console.error(`\n${items.length} titles checked: ${errors} error(s), ${warnings} warning(s).`);
console.error(`(formula warn ${FORMULA_WARN}/err ${FORMULA_CEIL}; near-dup cosine ${SIM_WARN}${STRICT ? '; --strict: warnings fail' : ''})`);
if (errors > 0 || (STRICT && warnings > 0)) { console.error('Title lint FAILED.'); process.exit(1); }
console.error('Title lint passed.');
