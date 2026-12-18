# Maintainer notes

Everything here needs push access to this repo and to the outskill.it app repo,
which is private. If you are contributing an achievement, you want
[CONTRIBUTING.md](./CONTRIBUTING.md) instead; nothing on this page is required
to open a pull request.

## The one rule about CI

`.github/workflows/validate.yml` must never run on a self-hosted runner. This
repo is public and takes fork pull requests, and a `pull_request` workflow runs
the workflow file *as it exists on the pull request branch*. A fork can put
whatever it likes in there. On a GitHub-hosted runner that is a throwaway VM; on
a self-hosted runner it is our own hardware. `runs-on: ubuntu-latest`, a
read-only `permissions:` block, and no repository secrets.

## Repository settings

Settings that live on GitHub rather than in a file, so they are easy to lose:

- **Webhook**: `push` events only, to the app's `/webhooks/github` endpoint,
  content type `application/json`, signed with the app's `GITHUB_WEBHOOK_SECRET`.
  Recent deliveries are under Settings, Webhooks.
- **Branch ruleset on `main`**: require a pull request and the `validate` check,
  block force pushes and deletion. Without it `CODEOWNERS` is decorative.
- **Actions**: require approval for workflows from first-time contributors, and
  keep the default `GITHUB_TOKEN` read-only.
- **Private vulnerability reporting** on, so the link in `SECURITY.md` works.

## Merging a pull request

A merge to `main` is a production deploy. The webhook fires, the sync job reads
the changed files at that commit, and the catalog updates within seconds.

CI checks that a file is *well formed*. It cannot tell you whether the change is
*correct*, and the difference matters most for edits to achievements people
already hold. The `Change impact on existing holders` step
(`scripts/review-impact.mjs`) writes a job summary listing exactly those edits.
Read it before merging. The traps it flags:

| change | what it does to holders |
|---|---|
| renaming a `slug` | the sync hides the old row and creates a fresh one, resetting `unlockedAt`, `evidence` and lifecycle for everyone who had it |
| adding `retiredAt` | nobody new can earn it; holders keep it, scoring while their credential is valid, and it becomes a 0-point Relic when that expires |
| adding `supersedes` | holders of the old exam who also hold the new one see the old one as a 0-point Relic; combos accept either version |
| loosening `rule.value` | mass-unlocks for people who never earned the credential |
| tightening `rule.value` | silently drops the achievement for current holders |
| deleting a file | hides the achievement for its holders |

Renaming a slug also means updating every `HAS_ALL_OF_BADGES` and
`HAS_ANY_OF_BADGES` rule that references the old one, in the same pull request.

Retiring an exam is `retiredAt`, not a deletion, and not a move to a `legacy`
folder. That keeps the unlock for its holders instead of taking it away.

## Category-derived combos

Some combo achievements require *every* member of a category, so their slug list
has to change whenever the category does. Which ones is declared in
`scripts/category-combos.json`; the expansion lives in
`scripts/gen-category-combos.mjs`.

After adding or removing an achievement in `github-certs`, `aws-skills`,
`msft-applied-skills`, `gcp-skill-badges` or `salesforce-superbadges`:

```bash
npm run combos     # rewrites the affected combo YAMLs in place
```

CI runs `npm run combos:check` and fails if they are stale. Note that this makes
the combo target's file show up in a pull request that only meant to add one
achievement; that is expected, not a mistake by the contributor.

## Regenerating the schema

`achievement.schema.json` is generated from the app's Zod schema. Never hand-edit
it. In the app repo:

```bash
npm run build:catalog-schema   # writes ../outskill.it.catalog/achievement.schema.json
```

Then commit the result here. The generator is
`scripts/build-catalog-schema.ts`; it imports every enum from
`src/catalog/schema.ts` so categories, rarities, resource types, challenge slugs,
platform milestones and Trailhead ranks cannot drift. The per-op rule payloads
and the `HAS_BADGE` `matchBy` variants are still hand-written there, so a change
to those in the Zod schema needs the same change in the generator.

## Adding a new category, in this order

`category` is a fixed enum and the sync validates incoming YAML against the
**currently deployed** app schema. Push catalog files using a brand new category
before the app knows about it and the sync rejects them. Worse, if the change is
a *move* (old path removed, new path added), the old versions get hidden and the
achievements disappear from the app entirely until you re-sync.

App first, fully deployed, then the catalog:

1. Add the category to `CategorySchema` in `src/catalog/schema.ts`.
2. Register it in the UI, or the data will sync and then not render:
   - `CATEGORIES` in `src/catalog/categories.ts`
   - `CAT_ICON` in `src/catalog/categoryIcons.ts`
   - `CERT_CATEGORIES` in `src/catalog/certCategories.ts`, if it is a
     certification category: it then groups as a cert on public profiles and
     may carry an `exam:` block
3. `npm run build:catalog-schema` in the app repo, commit the regenerated
   `achievement.schema.json` here.
4. Push the app and **wait for the deploy to finish.**
5. Only now push catalog YAML using the new category, and create the
   `achievements/<category>/` folder to match. `npm run validate` enforces that a
   file's folder equals its `category`.

The same app-before-catalog order applies to any new schema field, `series`,
`exam` and `supersedes` included, and to a new `exam.vendor` id.

### If achievements vanished

Once the schema is actually deployed, make a no-op change to the affected files
(append a newline) and push. They re-upsert with `hidden: false` and come back.

## Running everything locally

```bash
npm install
npm run check     # validate + title lint + series lint + combos check
```

`npm run impact` needs `BASE_SHA` set to whatever you want to diff against:

```bash
BASE_SHA=$(git rev-parse HEAD~1) npm run impact
```
