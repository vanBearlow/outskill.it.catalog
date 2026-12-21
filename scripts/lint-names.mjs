#!/usr/bin/env node
// Name-overlap lint: no achievement may unlock on another credential's name.
//
//   node scripts/lint-names.mjs
//
// `name_contains` (and `issuer_and_name`) match a case-insensitive substring,
// so a needle that sits inside a longer certification's name unlocks on that
// certification too: "Cloud Native Platform Engineer" (CNPE) is inside "Cloud
// Native Platform Engineering Associate" (CNPA). For every pair of name rules
// this checks whether the other rule's needle (plus its `level`) would trip
// this one, and fails unless this rule's `notContains` rules it out, or its
// `level` is not in that name. Fix by adding `notContains` with the word only
// the longer name has (`notContains: Associate`).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const ROOT = 'achievements';
const NAME_MATCHERS = new Set(['name_contains', 'issuer_and_name']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.yaml')) out.push(p);
  }
  return out;
}

const lc = (s) => (typeof s === 'string' && s ? s.toLowerCase() : undefined);

/** every name leaf of a rule tree (HAS_BADGE inside AND / OR / NOT as well) */
function leaves(rule, out = []) {
  if (!rule || typeof rule !== 'object') return out;
  if (rule.op === 'HAS_BADGE' && NAME_MATCHERS.has(rule.matchBy) && lc(rule.value)) {
    out.push({ needle: lc(rule.value), level: lc(rule.level), not: lc(rule.notContains), issuer: lc(rule.issuer) });
  }
  for (const c of rule.children ?? []) leaves(c, out);
  if (rule.child) leaves(rule.child, out);
  return out;
}

const rules = [];
for (const file of walk(ROOT)) {
  const doc = yaml.load(readFileSync(file, 'utf8'));
  for (const leaf of leaves(doc?.rule)) rules.push({ slug: doc.slug, file, ...leaf });
}

const problems = [];
for (const a of rules) {
  for (const b of rules) {
    if (a.slug === b.slug || a.needle === b.needle) continue;
    // the shortest name b's credential can have: its needle, plus its level
    const name = b.level ? `${b.needle} ${b.level}` : b.needle;
    if (!name.includes(a.needle)) continue;
    if (a.level && !name.includes(a.level)) continue;
    if (a.not && name.includes(a.not)) continue;
    // an issuer-scoped rule only overlaps a rule scoped to the same issuer, or to none
    if (a.issuer && b.issuer && !b.issuer.includes(a.issuer) && !a.issuer.includes(b.issuer)) continue;
    problems.push(`${a.file}: "${a.needle}" also matches ${b.slug} ("${b.needle}"); add notContains with a word only that name has`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(`ERROR ${p}`);
  console.error(`\n${problems.length} name overlap(s).`);
  process.exit(1);
}
console.log(`lint-names: ${rules.length} name rules, no overlaps.`);
