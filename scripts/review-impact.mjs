#!/usr/bin/env node
// Flag pull request changes that can damage achievements people already hold.
//
//   BASE_SHA=<sha> node scripts/review-impact.mjs
//
// Adding a new achievement is safe: nobody holds it yet. EDITING or REMOVING an
// existing one is not, and the schema cannot tell the difference, because every
// destructive change below is a perfectly valid file:
//
//   * renaming a slug        the sync hides the old row and creates a fresh one,
//                            resetting every holder's unlockedAt and evidence
//   * adding retiredAt       nobody new can earn it; holders keep scoring until
//                            their credential expires, then it is a 0-point Relic
//   * loosening rule.value   a shorter needle matches more credentials, so the
//                            achievement mass-unlocks for people who never earned it
//   * tightening rule.value  a needle that no longer matches silently DROPS the
//                            achievement for everyone currently holding it
//   * deleting a file        hides the achievement for its holders
//
// This step never fails the build; those edits are all legitimate maintenance
// (retiring an exam, repointing a dead badge image, gen-category-combos.mjs
// rewriting a combo target). It exists so the diff a reviewer needs to look at
// hardest is impossible to miss.

import { execFileSync } from 'node:child_process';
import yaml from 'js-yaml';

const BASE = process.env.BASE_SHA;
if (!BASE) {
  console.error('BASE_SHA is not set; nothing to compare against.');
  process.exit(0);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// Fields whose value people's unlock state depends on. A change to anything
// else (title, description, imageUrl, certName, resources) is cosmetic.
const LOAD_BEARING = ['slug', 'category', 'points', 'rarity', 'retiredAt', 'rule', 'series'];

const show = (ref, path) => {
  try {
    return yaml.load(git('show', `${ref}:${path}`));
  } catch {
    return null;
  }
};

const render = (v) => (v === undefined ? '(unset)' : JSON.stringify(v));

/** Walk a rule tree collecting the parts a reviewer actually needs to compare. */
function ruleFacts(rule, acc = { slugs: new Set(), needles: new Set(), ops: [] }) {
  if (!rule || typeof rule !== 'object') return acc;
  if (rule.op) acc.ops.push(rule.op);
  for (const s of rule.slugs ?? []) acc.slugs.add(s);
  if (typeof rule.value === 'string') acc.needles.add(`${rule.matchBy ?? rule.op}: "${rule.value}"${rule.level ? ` + level "${rule.level}"` : ''}`);
  if (rule.atLeast !== undefined) acc.needles.add(`${rule.op} atLeast ${rule.atLeast}`);
  for (const c of rule.children ?? []) ruleFacts(c, acc);
  return acc;
}

const diffSets = (before, after) => ({
  added: [...after].filter((x) => !before.has(x)),
  removed: [...before].filter((x) => !after.has(x)),
});

/**
 * A readable summary of a rule change. Dumping both JSON trees is useless for
 * the big category combos (some enumerate 40+ slugs), so report the delta.
 */
function describeRuleChange(oldRule, newRule) {
  const a = ruleFacts(oldRule);
  const b = ruleFacts(newRule);
  const out = [];

  const slugs = diffSets(a.slugs, b.slugs);
  if (slugs.added.length) out.push(`requires ${slugs.added.length} new slug(s): ${slugs.added.join(', ')}`);
  if (slugs.removed.length) out.push(`no longer requires ${slugs.removed.length} slug(s): ${slugs.removed.join(', ')}`);

  const needles = diffSets(a.needles, b.needles);
  for (const n of needles.removed) out.push(`dropped matcher ${n}`);
  for (const n of needles.added) out.push(`added matcher ${n}`);

  const opsBefore = a.ops.join('+');
  const opsAfter = b.ops.join('+');
  if (opsBefore !== opsAfter) out.push(`shape \`${opsBefore}\` to \`${opsAfter}\``);

  return out.length ? out : ['changed (no slug or matcher difference; check formatting)'];
}

let nameStatus;
try {
  nameStatus = git('diff', '--name-status', '-M', BASE, 'HEAD', '--', 'achievements');
} catch (err) {
  console.error(`could not diff against ${BASE}: ${err.message.split('\n')[0]}`);
  process.exit(0);
}

const added = [];
const notes = [];

for (const line of nameStatus.split('\n').filter(Boolean)) {
  const [code, ...paths] = line.split('\t');
  const kind = code[0];

  if (kind === 'A') {
    added.push(paths[0]);
    continue;
  }

  if (kind === 'D') {
    const old = show(BASE, paths[0]);
    notes.push({
      path: paths[0],
      headline: `DELETED (slug \`${old?.slug ?? '?'}\`)`,
      details: ['Holders lose this achievement. If the exam was retired, prefer setting `retiredAt` so holders keep it.'],
    });
    continue;
  }

  if (kind === 'R') {
    const [from, to] = paths;
    const old = show(BASE, from);
    const now = show('HEAD', to);
    const details = [`Moved from \`${from}\``];
    if (old?.slug !== now?.slug) {
      details.push(`Slug changed \`${old?.slug}\` to \`${now?.slug}\`. This RESETS unlock state for everyone holding it, and every HAS_ALL_OF_BADGES / HAS_ANY_OF_BADGES rule referencing the old slug must be updated in this same pull request.`);
    }
    notes.push({ path: to, headline: 'RENAMED', details });
    continue;
  }

  // Modified.
  const path = paths[0];
  const old = show(BASE, path);
  const now = show('HEAD', path);
  if (!old || !now) continue;

  const changed = LOAD_BEARING.filter((f) => JSON.stringify(old[f]) !== JSON.stringify(now[f]));
  if (!changed.length) continue;

  const details = changed.flatMap((f) => {
    if (f === 'rule') {
      return [
        '`rule` changed. Verify the new value against a real credential: too loose mass-unlocks, too tight silently drops holders.',
        ...describeRuleChange(old.rule, now.rule).map((d) => `  - ${d}`),
      ];
    }
    const delta = `\`${f}\`: ${render(old[f])} to ${render(now[f])}`;
    if (f === 'slug') return [`${delta}  <-- RESETS unlock state for all holders; update every rule referencing the old slug`];
    if (f === 'retiredAt' && old.retiredAt === undefined) return [`${delta}  <-- nobody new can earn it; holders keep it until their credential expires, then it is a 0-point Relic`];
    if (f === 'points') return [`${delta}  <-- changes everyone's score`];
    return [delta];
  });

  notes.push({ path, headline: `MODIFIED (${changed.join(', ')})`, details });
}

// --- report -------------------------------------------------------------
const lines = [];
lines.push('## Catalog change impact', '');
lines.push(`Added: **${added.length}** · Existing achievements touched: **${notes.length}**`, '');

if (!notes.length) {
  lines.push(added.length
    ? 'Only new achievements in this pull request. Nothing existing was edited, so no holder can lose or gain an unlock they did not earn.'
    : 'No achievement files changed.');
} else {
  lines.push('These edits change achievements people may already hold. Worth a close look before merging:', '');
  for (const n of notes) {
    lines.push(`### \`${n.path}\``, `${n.headline}`, '');
    // Details that already begin with whitespace are nested sub-bullets.
    for (const d of n.details) lines.push(/^\s/.test(d) ? d.replace(/^ {2}/, '  ') : `- ${d}`);
    lines.push('');
  }
}

const summary = lines.join('\n');
console.log(summary);

if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
}
if (process.env.GITHUB_ACTIONS) {
  for (const n of notes) {
    console.log(`::warning file=${n.path}::${n.headline} - existing achievement, holders may be affected. See the job summary.`);
  }
}
