#!/usr/bin/env node
// Series-invariant lint for the achievement catalog.
//
//   node scripts/lint-series.mjs            # report; fail only on hard errors
//
// Checks, per distinct series.key:
//
//   1. CONSISTENT KIND    - all members share the same `kind`. ERROR on mismatch.
//   2. CONSISTENT LABEL   - all members share the same `label`. ERROR on mismatch.
//   3. EDITION UNIQUENESS - for kind=edition, every member has a unique `edition`. ERROR on duplicate.
//   4. TIER VALIDITY      - for kind=tier, every member has a unique `tier`,
//                           tiers are integers, and they are contiguous from 1. ERROR on
//                           duplicate, gap, or not starting at 1.
//   5. SINGLETON          - a series with only ONE member is suspicious. WARN (not error).
//
// Files without a `series` block are silently ignored.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'achievements';

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.yaml')) out.push(p);
  }
  return out;
}

function parseSeries(file) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  let inSeries = false;
  const series = {};
  for (const line of lines) {
    if (/^series:\s*$/.test(line)) { inSeries = true; continue; }
    if (inSeries) {
      // series block ends at next top-level key (no leading spaces)
      if (/^\S/.test(line) && !/^\s/.test(line) && line.trim() !== '') { inSeries = false; continue; }
      const m = line.match(/^\s{2}(\w+):\s*(.+?)\s*$/);
      if (m) series[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
    }
  }
  if (!series.key) return null;
  return { file, ...series, tier: series.tier !== undefined ? Number(series.tier) : undefined };
}

const all = walk(ROOT).map(parseSeries).filter(Boolean);

// Group by key
const byKey = new Map();
for (const item of all) {
  if (!byKey.has(item.key)) byKey.set(item.key, []);
  byKey.get(item.key).push(item);
}

let errors = 0, warnings = 0;

const report = (hard, label, lines) => {
  if (hard) errors++; else warnings++;
  console.error(`\n[${hard ? 'ERROR' : 'warn '}] ${label}:`);
  for (const l of lines) console.error(`      ${l}`);
};

for (const [key, members] of [...byKey.entries()].sort()) {
  // 5. Singleton warning
  if (members.length === 1) {
    report(false, `series "${key}" has only 1 member`, [members[0].file]);
  }

  // 1. Consistent kind
  const kinds = new Set(members.map((m) => m.kind));
  if (kinds.size > 1) {
    report(true, `series "${key}" has mixed kinds: ${[...kinds].join(', ')}`, members.map((m) => `${m.file} (kind: ${m.kind})`));
  }

  // 2. Consistent label
  const labels = new Set(members.map((m) => m.label));
  if (labels.size > 1) {
    report(true, `series "${key}" has mixed labels: ${[...labels].map((l) => `"${l}"`).join(', ')}`, members.map((m) => `${m.file} (label: ${m.label})`));
  }

  const kind = members[0].kind;

  if (kind === 'edition') {
    // 3. Edition uniqueness
    const editionSeen = new Map();
    for (const m of members) {
      if (!m.edition) {
        report(true, `series "${key}" member missing edition field`, [m.file]);
        continue;
      }
      if (editionSeen.has(m.edition)) {
        report(true, `series "${key}" duplicate edition "${m.edition}"`, [editionSeen.get(m.edition), m.file]);
      } else {
        editionSeen.set(m.edition, m.file);
      }
    }
  }

  if (kind === 'tier') {
    // 4. Tier validity: unique, contiguous from 1
    const tiers = members.map((m) => m.tier).filter((t) => t !== undefined && !Number.isNaN(t));
    const missingTier = members.filter((m) => m.tier === undefined || Number.isNaN(Number(m.tier)));
    for (const m of missingTier) {
      report(true, `series "${key}" member missing or non-numeric tier field`, [m.file]);
    }
    // Check uniqueness
    const tierSeen = new Map();
    for (const m of members) {
      if (m.tier === undefined || Number.isNaN(m.tier)) continue;
      if (tierSeen.has(m.tier)) {
        report(true, `series "${key}" duplicate tier ${m.tier}`, [tierSeen.get(m.tier), m.file]);
      } else {
        tierSeen.set(m.tier, m.file);
      }
    }
    // Check contiguous from 1
    const uniqueTiers = [...new Set(tiers)].sort((a, b) => a - b);
    if (uniqueTiers.length > 0) {
      if (uniqueTiers[0] !== 1) {
        report(true, `series "${key}" tiers do not start at 1 (lowest found: ${uniqueTiers[0]})`, members.map((m) => m.file));
      } else {
        for (let i = 1; i < uniqueTiers.length; i++) {
          if (uniqueTiers[i] !== uniqueTiers[i - 1] + 1) {
            report(true, `series "${key}" tiers are not contiguous: gap between ${uniqueTiers[i - 1]} and ${uniqueTiers[i]}`, members.map((m) => m.file));
            break;
          }
        }
      }
    }
  }
}

// --- verdict ------------------------------------------------------------------
console.error(`\n${all.length} series members across ${byKey.size} series checked: ${errors} error(s), ${warnings} warning(s).`);
if (errors > 0) { console.error('Series lint FAILED.'); process.exit(1); }
console.error('Series lint passed.');
