#!/usr/bin/env node
// Validate every achievement YAML against achievement.schema.json, and check
// that each filename matches its slug.
//
//   node scripts/validate-catalog.mjs
//
// Replaces the old CI loop that shelled out to `npx ajv` once per file (542
// process spawns, ~4 minutes). This compiles the schema once and validates in
// memory, so the whole catalog checks in about a second.
//
// Error messages are written for someone who has never seen this repo before:
// when a `rule` fails, the reported errors come from the ONE rule variant that
// matches the node's `op` (and `matchBy`), not from all 21 branches of the
// anyOf. On GitHub Actions each problem is also emitted as a `::error file=`
// annotation so it lands inline on the pull request diff.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import yaml from 'js-yaml';

const ROOT = 'achievements';
const SCHEMA = 'achievement.schema.json';
const onCI = !!process.env.GITHUB_ACTIONS;

// --- collect files ------------------------------------------------------
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.yaml')) out.push(p);
  }
  return out;
}

// js-yaml turns an unquoted `retiredAt: 2026-01-01` into a Date, which
// JSON.stringify would render as a full timestamp and fail `format: date`.
// The app accepts both (z.coerce.date()), so normalise rather than reject:
// a hand-written file works whether or not the contributor quoted the date.
function normaliseDates(node) {
  if (node instanceof Date) return node.toISOString().slice(0, 10);
  if (Array.isArray(node)) return node.map(normaliseDates);
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, normaliseDates(v)]));
  }
  return node;
}

// --- schema ------------------------------------------------------------
const schema = JSON.parse(readFileSync(SCHEMA, 'utf8'));
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

// Index the rule variants by op (and matchBy) so a bad rule can be re-checked
// against just the branch the author clearly meant.
const ruleVariants = schema.$defs?.rule?.anyOf ?? [];
const variantKey = (v) => {
  const op = v.properties?.op?.const;
  const mb = v.properties?.matchBy?.const;
  return mb ? `${op}/${mb}` : op;
};
const byKey = new Map(ruleVariants.map((v) => [variantKey(v), v]));
const validOps = [...new Set(ruleVariants.map((v) => v.properties?.op?.const))].filter(Boolean);
const matchBys = ruleVariants
  .filter((v) => v.properties?.op?.const === 'HAS_BADGE')
  .map((v) => v.properties?.matchBy?.const);

// Compile each LEAF variant standalone. AND/OR are handled structurally in JS
// below so a bad grandchild is reported at its own path instead of replaying
// every branch of the anyOf.
const COMBINATORS = new Set(['AND', 'OR']);
const leafValidators = new Map();
for (const [key, v] of byKey) {
  if (COMBINATORS.has(v.properties?.op?.const)) continue;
  leafValidators.set(key, ajv.compile(v));
}

const fmt = (errs) =>
  errs.map((e) => {
    const where = e.instancePath ? `${e.instancePath} ` : '';
    const allowed = e.params?.allowedValues ? ` (${e.params.allowedValues.join(', ')})` : '';
    return `${where}${e.message}${allowed}`;
  });

/**
 * Best-effort, human-readable reasons a rule node is invalid. Recurses through
 * AND/OR so the message points at the exact child that is wrong, e.g.
 *   rule.children[1] (COUNT_IN_CATEGORY): /category must be equal to one of ...
 */
function explainRule(rule, path = 'rule') {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    return [`${path} must be a mapping with an \`op:\` key`];
  }
  const { op, matchBy } = rule;
  if (!op) return [`${path} is missing \`op\`. One of: ${validOps.join(', ')}`];
  if (!validOps.includes(op)) return [`${path} has unknown op "${op}". One of: ${validOps.join(', ')}`];

  if (COMBINATORS.has(op)) {
    const extra = Object.keys(rule).filter((k) => k !== 'op' && k !== 'children');
    const out = extra.length ? [`${path} (${op}) has unexpected key(s): ${extra.join(', ')}`] : [];
    if (!Array.isArray(rule.children) || rule.children.length === 0) {
      out.push(`${path} (${op}) needs a non-empty \`children:\` list`);
      return out;
    }
    rule.children.forEach((child, i) => out.push(...explainRule(child, `${path}.children[${i}]`)));
    return out;
  }

  if (op === 'HAS_BADGE') {
    if (!matchBy) return [`${path} (HAS_BADGE) is missing \`matchBy\`. One of: ${matchBys.join(', ')}`];
    if (!matchBys.includes(matchBy)) return [`${path} has unknown matchBy "${matchBy}". One of: ${matchBys.join(', ')}`];
  }
  const key = op === 'HAS_BADGE' ? `${op}/${matchBy}` : op;
  const v = leafValidators.get(key);
  if (!v) return [`${path} op ${key} has no schema variant`];
  if (v(rule)) return []; // this node is fine
  return fmt(v.errors).map((m) => `${path} (${key}): ${m}`);
}

// Every slug a combo rule names (HAS_ALL_OF_BADGES / HAS_ANY_OF_BADGES), at
// any depth under AND/OR.
function slugRefs(rule, out = []) {
  if (!rule || typeof rule !== 'object') return out;
  if (Array.isArray(rule.slugs)) out.push(...rule.slugs.filter((s) => typeof s === 'string'));
  if (Array.isArray(rule.children)) rule.children.forEach((c) => slugRefs(c, out));
  return out;
}

// --- run ---------------------------------------------------------------
const files = walk(ROOT);
let failed = 0;
// slug -> { file, supersedes } for the cross-file checks after the loop
const docs = new Map();

for (const file of files) {
  const problems = [];
  let doc;

  try {
    doc = normaliseDates(yaml.load(readFileSync(file, 'utf8')));
  } catch (err) {
    problems.push(`YAML does not parse: ${err.message.split('\n')[0]}`);
  }

  if (doc !== undefined) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      problems.push('file must contain a single YAML mapping');
    } else {
      if (!validate(doc)) {
        const errs = validate.errors;
        const ruleErrs = errs.filter((e) => e.instancePath.startsWith('/rule'));
        const otherErrs = errs.filter((e) => !e.instancePath.startsWith('/rule'));
        problems.push(...fmt(otherErrs));
        if (ruleErrs.length) {
          const explained = explainRule(doc.rule);
          // Never swallow a failure: if the friendly explainer somehow finds
          // nothing, fall back to ajv's raw output rather than passing the file.
          problems.push(...(explained.length ? explained : fmt(ruleErrs)));
        }
      }

      // The filename is load-bearing: slugs are referenced by combo rules, and
      // renaming one later resets every holder's unlock state.
      const stem = file.split('/').pop().replace(/\.yaml$/, '');
      if (doc.slug && doc.slug !== stem) {
        problems.push(`filename is "${stem}.yaml" but slug is "${doc.slug}". They must match; rename the file, not the slug.`);
      }
      if (doc.slug) docs.set(doc.slug, { file, supersedes: doc.supersedes?.slug ?? null, refs: slugRefs(doc.rule), hiddenUntilEarned: doc.hiddenUntilEarned === true });
      // dates are normalised to YYYY-MM-DD strings above, so they compare as text
      const { betaFrom, betaUntil } = doc.exam ?? {};
      if (betaFrom && betaUntil && String(betaFrom) > String(betaUntil)) {
        problems.push(`exam.betaFrom (${betaFrom}) is after exam.betaUntil (${betaUntil}); the beta must start before it ends.`);
      }
      const dir = file.split('/').slice(-2, -1)[0];
      if (doc.category && doc.category !== dir) {
        problems.push(`lives in achievements/${dir}/ but declares category "${doc.category}". Move it to achievements/${doc.category}/.`);
      }
    }
  }

  if (problems.length) {
    failed++;
    console.error(`\n${file}`);
    for (const p of problems) {
      console.error(`  ${p}`);
      if (onCI) console.log(`::error file=${file}::${p}`);
    }
  }
}

// --- combo members ---------------------------------------------------------
// A combo that names a slug no file has can never unlock, and the app shows
// the raw slug as a requirement. Usually a renamed slug whose combos were not
// updated: point the combo at the new slug.
// And a combo everyone can see may not name one hidden until earned: its
// requirement list would give it away.
for (const [, { file, refs, hiddenUntilEarned }] of docs) {
  const named = [...new Set(refs)];
  const problems = [
    ...named.filter((s) => !docs.has(s)).map((s) => `rule names slug "${s}", but no achievement has that slug`),
    ...(hiddenUntilEarned ? [] : named.filter((s) => docs.get(s)?.hiddenUntilEarned).map((s) => `rule names "${s}", which is hidden until earned; only another achievement hidden until earned may name it`)),
  ];
  if (!problems.length) continue;
  failed++;
  console.error(`\n${file}`);
  for (const p of problems) {
    console.error(`  ${p}`);
    if (onCI) console.log(`::error file=${file}::${p}`);
  }
}

// --- exam versions (supersedes) ------------------------------------------
// A newer version names the file it replaces. That file must exist, only one
// file may replace it, and the links must not loop -- otherwise the app
// ignores the link and the versions stop counting as one certification.
const claimedBy = new Map();
for (const [slug, { file, supersedes }] of docs) {
  if (!supersedes) continue;
  const problems = [];
  if (!docs.has(supersedes)) problems.push(`supersedes "${supersedes}", but no achievement has that slug`);
  if (claimedBy.has(supersedes)) problems.push(`supersedes "${supersedes}", which ${claimedBy.get(supersedes)} already supersedes; one newer version per exam`);
  else claimedBy.set(supersedes, `${slug}.yaml`);
  const seen = new Set([slug]);
  for (let at = supersedes; at && docs.has(at); at = docs.get(at).supersedes) {
    if (seen.has(at)) { problems.push(`supersedes forms a loop through "${at}"`); break; }
    seen.add(at);
  }
  if (problems.length) {
    failed++;
    console.error(`\n${file}`);
    for (const p of problems) {
      console.error(`  ${p}`);
      if (onCI) console.log(`::error file=${file}::${p}`);
    }
  }
}

console.error(
  failed
    ? `\n${failed} of ${files.length} file(s) invalid.`
    : `${files.length} files valid against ${SCHEMA}.`,
);
process.exit(failed ? 1 : 0);
