# outskill.it.catalog

The achievement catalog for **[outskill.it](https://outskill.it)**, a place to
put the certifications you have collected somewhere better than a LinkedIn
banner.

One YAML file per achievement, under `achievements/<category>/<slug>.yaml`. Merge
a pull request here and a webhook syncs it into the live app within seconds, so
this repo is the source of truth for what the app shows. The whole catalog is
browsable at <https://outskill.it/docs/achievements>, and every file is also a
public page there: `achievements/devops/hashi-vault-associate.yaml` is
<https://outskill.it/docs/achievements/hashi-vault-associate>.

```yaml
slug: hashi-vault-associate
title: "The Master of Unsealing"
description: >
  You manage secrets, dynamic credentials, and encryption services with Vault, connecting
  access to policy instead of embedding keys in application configuration. You understand
  how applications obtain what they need without inheriting permanent unrestricted
  credentials. The hardcoded API key belongs to an earlier chapter, one you would rather not
  discuss.
category: devops
rarity: rare
points: 30
certName: 'HashiCorp Certified: Vault Associate'
imageUrl: https://images.credly.com/images/b84d57ba-ca59-432e-a5e5-d4cafc63c25b/blob
triggerLabel: credly.profile
exam:
  vendor: hashicorp
rule:
  op: HAS_BADGE
  matchBy: name_contains
  value: 'HashiCorp Certified: Vault Associate'
```

That is the whole shape. `rule` is the part that matters: it decides which
credential unlocks the achievement, and it is the part that is easiest to get
subtly wrong. `exam` carries the facts about the exam behind a certification
(code, official names, length, prerequisites, beta window) for the exam planner
and the public page.

## Adding one

Use the web editor, **Create your own achievement**:
<https://outskill.it/docs/validator>.

It reads your actual public credential, fills in the rule with the exact value
the validator stores, previews the real card, validates against this repo's
schema, and hands you a pre-filled pull request. The reason to use it rather than
copying an existing file is boring but decisive: the credential name an issuer
*displays* is frequently not the name the validator *stores*, and guessing that
string is the single most common way to end up with an achievement that never
unlocks for anyone.

By hand: read [CONTRIBUTING.md](./CONTRIBUTING.md).

## Running the checks

```bash
npm install
npm run check
```

Same set CI runs: schema validation, filename and folder agreement, title lint,
series invariants, and category-combo freshness. It takes about a second, so
there is no reason to find out from CI instead.

## What is in here

| path | |
|---|---|
| `achievements/<category>/<slug>.yaml` | the catalog, one file per achievement |
| `achievement.schema.json` | generated from the app's Zod schema; CI validates every file against it. Do not hand-edit |
| `scripts/` | the validator and the lints CI runs |
| `inactive/` | drafts that are not live and not validated. See [inactive/README.md](./inactive/README.md) |

## Conventions worth knowing before you write anything

**The filename must equal the `slug`, and the folder must equal the
`category`.** CI enforces both.

**The slug is the certification's name, not the achievement's title.** Use the
recognised name or acronym, so `cka` and `pl-500-power-automate-rpa`, never the
themed title. Titles are jokes and they change; slugs are referenced by combo
rules and by people's unlock records.

**Renaming a slug is destructive.** The sync treats it as a different
achievement: it hides the old row and creates a fresh one, which resets unlock
state for everyone who had it. Worth getting right the first time.

**Retired exams get a `retiredAt` date, not a deletion.** From that day nobody
new can earn the achievement, but holders keep it. While their own credential is
valid it stays active and keeps its points (a retired exam can stay valid for
years). Once it expires it can no longer be renewed, so it becomes a Relic:
still on their profile, worth 0 points. Deleting the file takes it away from
them instead.

**A new version of an exam is a new file that `supersedes` the old one.** When
SAP-C02 becomes SAP-C03, the old file gets a `retiredAt` and a new file (slug
plus the new exam code, e.g. `aws-solutions-architect-professional-sap-c03`)
names it in `supersedes`. Combos that list either version accept both, so no
rule has to change. See CONTRIBUTING.md.

**Only certification categories carry an `exam:` block**: `cloud`, `security`,
`networking`, `data`, `ai`, `business`, `backend`, `devops` and `github-certs`.
Skill badges, superbadges and courses are not exams. The fields are in
[CONTRIBUTING.md](./CONTRIBUTING.md#exam-facts).

**Titles are jokes, descriptions are dry.** The house style is a real
description of the credential followed by a straight-faced kicker. The joke is
always at the expense of the certification, the vendor, or the culture of
collecting badges, and never at the expense of the person who earned it. CI lints
for duplicate titles and worn-out formulas, so the fourth "...Whisperer" gets
flagged.

## Rules, briefly

17 ops. The authoritative grammar is `achievement.schema.json`, and
[CONTRIBUTING.md](./CONTRIBUTING.md#the-matching-rule) walks through each one.

- **Credential matchers**: `HAS_BADGE`, `HAS_MSFT_APPLIED_SKILL`,
  `HAS_TRAILHEAD_SUPERBADGE`, `HAS_AGENTBLAZER`
- **Chains over other achievements**: `HAS_ALL_OF_BADGES`, `HAS_ANY_OF_BADGES`,
  `COUNT_IN_CATEGORY`
- **Counters**: `MSFT_TRAINING_HOURS`, `MSFT_LEARNING_PATHS`, `MSFT_MODULES`,
  `TRAILHEAD_BADGES`, `TRAILHEAD_TRAILS`, `TRAILHEAD_RANK`
- **Platform events**: `COMPLETED_CHALLENGE`, `PLATFORM_MILESTONE` (maintainer
  territory; these only fire from in-app state)
- **Combinators**: `AND`, `OR`

The common case is a single `HAS_BADGE`:

```yaml
rule:
  op: HAS_BADGE
  matchBy: name_contains       # credly_id | name_contains | issuer_and_name
                               # | oracle_name_contains | skilljar_name_contains
  value: "AWS Certified Solutions Architect"
  level: "Professional"        # optional second substring
  notContains: "Early Adopter" # optional: a longer name this one must not match
```

Combos chain other achievements by slug. Cycles are rejected at sync time:

```yaml
rule:
  op: HAS_ALL_OF_BADGES
  slugs:
    - aws-solutions-architect-professional
    - azurely-certified
    - gcp-professional-whisperer
```

## Other files

- [CONTRIBUTING.md](./CONTRIBUTING.md), the full field reference and the rule grammar
- [MAINTAINERS.md](./MAINTAINERS.md), deploy ordering and everything that needs app access
- [SECURITY.md](./.github/SECURITY.md), how to report something privately
- [CODE_OF_CONDUCT.md](./.github/CODE_OF_CONDUCT.md)

## License

[MIT](./LICENSE).

That covers the YAML, the scripts and the docs. It does **not** cover the badge
artwork: `imageUrl` mostly points at images hosted by the issuers themselves
(Credly, Microsoft, Salesforce, Oracle), and those stay theirs. Certification
names and logos belong to their respective vendors, none of whom are affiliated
with or endorse this project.
