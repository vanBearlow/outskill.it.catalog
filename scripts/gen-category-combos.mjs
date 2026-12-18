#!/usr/bin/env node
// Expand `allInCategory` markers in category-derived combos into concrete
// HAS_ALL_OF_BADGES slug lists, sourced from live category membership.
//
//   node scripts/gen-category-combos.mjs           # rewrite target YAMLs in place
//   node scripts/gen-category-combos.mjs --check    # CI: exit 1 if any target is stale
//
// WHICH combos are category-derived lives in scripts/category-combos.json.
// The app never sees the markers: each target file keeps a plain enumerated
// HAS_ALL_OF_BADGES that the schema and every render surface already understand.
// This generator only keeps that enumerated list in sync with the category, so
// adding a member no longer means hand-editing the combo (and it can never drift).
//
// Ordering: existing members keep their current position (so the requirement
// checklist reads the same); genuinely new members are appended in sorted order.
// Removed/retired/excluded members drop out. Retired == retiredAt <= now, matching
// the app's evaluator (which already strips retired members from HAS_ALL rules).

import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const ROOT = 'achievements';
const MANIFEST = 'scripts/category-combos.json';
const check = process.argv.includes('--check');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.yaml')) out.push(p);
  }
  return out;
}

// --- load catalog -------------------------------------------------------
const now = Date.now();
const slugToFile = new Map();
const catActive = new Map(); // category -> Set(active slug)
for (const f of walk(ROOT)) {
  const y = yaml.load(readFileSync(f, 'utf8'));
  if (!y || !y.slug) continue;
  slugToFile.set(y.slug, f);
  const retiredAt = y.retiredAt ? new Date(y.retiredAt).getTime() : null;
  const retired = retiredAt != null && retiredAt <= now;
  if (!retired) {
    if (!catActive.has(y.category)) catActive.set(y.category, new Set());
    catActive.get(y.category).add(y.slug);
  }
}

// --- expansion ----------------------------------------------------------
function firstAllOfSlugs(rule) {
  if (!rule || typeof rule !== 'object') return [];
  if (rule.op === 'HAS_ALL_OF_BADGES') return rule.slugs || [];
  if (rule.children) {
    for (const c of rule.children) {
      const s = firstAllOfSlugs(c);
      if (s.length) return s;
    }
  }
  return [];
}

function expand(node, currentSlugs, ctx) {
  if (!node || typeof node !== 'object') return node;
  if (node.allInCategory) {
    const cat = node.allInCategory;
    if (!catActive.has(cat)) {
      throw new Error(`${ctx}: allInCategory references unknown/empty category "${cat}"`);
    }
    const exclude = new Set(node.exclude || []);
    const members = new Set([...catActive.get(cat)].filter(s => !exclude.has(s)));
    for (const s of node.plus || []) members.add(s);
    const kept = currentSlugs.filter(s => members.has(s));          // preserve order
    const keptSet = new Set(kept);
    const added = [...members].filter(s => !keptSet.has(s)).sort((a, b) => a.localeCompare(b));
    return { op: 'HAS_ALL_OF_BADGES', slugs: [...kept, ...added] };
  }
  if (node.op === 'AND' || node.op === 'OR') {
    return { op: node.op, children: (node.children || []).map(c => expand(c, currentSlugs, ctx)) };
  }
  return { ...node }; // passthrough leaf (e.g. TRAILHEAD_RANK)
}

// --- serialize a rule back to YAML (matches the catalog's inline-slugs style) --
function scalar(v) {
  if (typeof v !== 'string') return String(v);
  return /[:#{}\[\],&*!|>'"%@`]/.test(v) || v.trim() !== v ? JSON.stringify(v) : v;
}

function ruleLines(node, ind) {
  const out = [`${ind}op: ${node.op}`];
  for (const [k, v] of Object.entries(node)) {
    if (k === 'op') continue;
    if (k === 'slugs') {
      out.push(`${ind}slugs: [${v.join(', ')}]`);
    } else if (k === 'children') {
      out.push(`${ind}children:`);
      for (const child of v) {
        const cl = ruleLines(child, ind + '    ');
        cl[0] = `${ind}  - ` + cl[0].slice(ind.length + 4);
        out.push(...cl);
      }
    } else {
      out.push(`${ind}${k}: ${scalar(v)}`);
    }
  }
  return out;
}

// --- process each target ------------------------------------------------
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
let stale = 0;
let missing = 0;

for (const [slug, ruleSpec] of Object.entries(manifest.targets)) {
  const file = slugToFile.get(slug);
  if (!file) { console.error(`ERROR: target "${slug}" not found in ${ROOT}`); missing++; continue; }

  const original = readFileSync(file, 'utf8');
  const parsed = yaml.load(original);
  const currentSlugs = firstAllOfSlugs(parsed.rule);
  const newRule = expand(ruleSpec, currentSlugs, slug);

  const lines = original.split('\n');
  const idx = lines.findIndex(l => /^rule:\s*$/.test(l));
  if (idx === -1) { console.error(`ERROR: ${file} has no top-level "rule:" line`); missing++; continue; }

  const head = lines.slice(0, idx).join('\n');
  const body = ['rule:', ...ruleLines(newRule, '  ')].join('\n');
  const next = `${head}\n${body}\n`;

  if (next !== original) {
    stale++;
    const before = firstAllOfSlugs(parsed.rule);
    const after = firstAllOfSlugs(newRule);
    const added = after.filter(s => !before.includes(s));
    const removed = before.filter(s => !after.includes(s));
    console.log(`${check ? 'STALE' : 'updated'}: ${slug} (${before.length} -> ${after.length}` +
      `${added.length ? `, +${added.join(', +')}` : ''}${removed.length ? `, -${removed.join(', -')}` : ''})`);
    if (!check) writeFileSync(file, next);
  }
}

if (missing) { console.error(`\n${missing} target(s) could not be resolved.`); process.exit(2); }
if (check && stale) {
  console.error(`\n${stale} combo(s) are out of sync with their category. Run: node scripts/gen-category-combos.mjs`);
  process.exit(1);
}
console.log(check ? `\nAll ${Object.keys(manifest.targets).length} category-derived combos are in sync.`
                  : `\nDone. ${stale} file(s) updated.`);
