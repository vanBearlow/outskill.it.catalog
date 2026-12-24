# Contributing achievements

This repo is the achievement catalog for **outskill.it**. Every `*.yaml` file
here is one achievement. A push to `main` syncs the catalog into the live app
via a webhook, so the files in `main` are what users see.

The easiest and safest way to add an achievement is the **Create your own
achievement** editor: **https://outskill.it/docs/validator** (the old
`/schema-tool` URL redirects there). It inspects your public credential, shows
you the exact value the validator stores, lets you fill in the achievement,
previews the real card, and opens a pre-filled pull request for you. No git
needed. If you would rather edit by hand, read on.

## Run the checks before you push

```bash
npm install
npm run check
```

That runs everything CI runs, in about a second. The validator reports problems
per file in plain language, so it is worth running before opening the pull
request rather than after.

Individually, if you want to narrow things down:

| command | |
|---|---|
| `npm run validate` | schema, filename equals slug, folder equals category |
| `npm run lint:titles` | duplicate and formulaic titles |
| `npm run lint:series` | `series:` invariants across files |
| `npm run lint:names` | no rule's name also matches another certification |
| `npm run combos:check` | category-derived combos are up to date |
| `npm run combos` | regenerate those combos (see below) |

## File layout

```
achievements/<category>/<slug>.yaml
```

- The **filename must equal the `slug`**, and the **folder must equal the
  `category`**. CI enforces both.
- `slug` is lowercase kebab-case, 2 to 64 characters: `^[a-z0-9-]{2,64}$`.
- The slug is the **certification's** name, not the achievement's title: `cka`,
  not `kubeception`. Titles are jokes and get rewritten; slugs are referenced by
  combo rules and by people's unlock records, and renaming one later resets
  unlock state for everyone holding it.
- Pick one of the existing `<category>` folders below. Adding a brand new
  category is maintainer-only, because the app has to learn the category before
  any file using it is pushed or the sync rejects it. See
  [MAINTAINERS.md](./MAINTAINERS.md).

## If your category has a combo achievement

Five categories have a combo achievement that requires *every* member of the
category, so its slug list has to be regenerated whenever the category gains a
file: `github-certs`, `aws-skills`, `msft-applied-skills`, `gcp-skill-badges`
and `salesforce-superbadges`.

If you add an achievement to one of those, run:

```bash
npm run combos
```

That rewrites the combo achievement's YAML in place. Commit that file along with
yours. Your pull request will then touch a file you did not write, which is
expected. Skipping this step fails `npm run combos:check` in CI.

## The fields

The authoritative shape is [`achievement.schema.json`](./achievement.schema.json)
(generated from the app's schema; PR CI validates every file against it).

| field | required | notes |
|---|---|---|
| `slug` | yes | kebab-case, matches the filename |
| `title` | yes | 1 to 120 chars, the card's display name |
| `description` | yes | 1 to 2000 chars, the flavor text. No em dashes (the app strips them). |
| `category` | yes | one of the categories below, and it must match the folder |
| `rarity` | yes | `common` / `uncommon` / `rare` / `epic` / `legendary` |
| `points` | yes | integer 0 to 1000 |
| `certName` | no | the official credential name, for display |
| `imageUrl` | no | badge image URL |
| `reward` | no | short reward note |
| `triggerLabel` | no | which validator provides the credential (see below) |
| `retiredAt` | no | date the vendor retired the exam, as `"YYYY-MM-DD"`. From then on nobody new can earn it. A holder whose credential is still valid keeps it active, with its points. When that credential expires it cannot be renewed any more, so it becomes a Relic: still earned, 0 points. Set this instead of deleting the file or moving it to a "legacy" category. Quote it, by convention, so YAML keeps it a string. |
| `exam` | no | facts about the exam behind a certification; certification categories only (see "Exam facts" below) |
| `vendor` | no | who issues it, for an achievement that has no `exam:` block and whose category does not already say (a Google Career Certificate, a partner badge). One of the vendor ids in the schema |
| `topics` | no | what the credential is mainly about, across vendors, from a fixed list: `agents` (AI agents, MCP) and `kubernetes`. Write it as `topics: [agents]`. The app groups certifications by these (Unsealed's personas count them), never by name. A new topic is added to the app's schema first |
| `supersedes` | no | this achievement is the newer version of another exam (see "New exam versions" below) |
| `hiddenUntilEarned` | no | `true` for an achievement that nobody sees in the app until they hold it (see "Hidden until earned" below) |
| `resources` | no | up to 20 "how to earn this" links shown with the achievement (see below) |
| `series` | no | display stacking for related achievements (see below) |
| `rule` | yes | how the credential is matched (see below) |

For `salesforce-superbadges`, omit `Superbadge:` from the `title` (the card's display name). Keep `Superbadge:` in `certName` when that is part of the official credential name. `npm run lint:titles` enforces this convention.

**Categories:** `cloud`, `security`, `networking`, `data`, `ai`, `business`,
`backend`, `devops`, `aws-skills`, `msft-applied-skills`, `gcp-skill-badges`,
`salesforce-superbadges`, `anthropic-skills`, `github-certs`, `streaks`,
`feats-of-strength`. The schema also accepts `legacy`, which no file uses any
more; retire an exam with `retiredAt` instead.

**triggerLabel** (the source the credential comes from):
`credly.profile`, `accredible.wallet`, `microsoft.learn`,
`salesforce.trailhead`, `oracle.certs`, `anthropic.academy`. Platform
achievements use `outskill.it` or `challenge.<name>`; those are maintainer
territory.

## The matching rule

The common case matches a credential by name:

```yaml
rule:
  op: HAS_BADGE
  matchBy: name_contains
  value: Salesforce Certified Tableau Desktop Foundations
```

`matchBy: name_contains` is a **case-insensitive substring** of the credential
name **as the validator actually stores it**, which is often not the name shown
on the badge. For example Microsoft Learn stores
`Power Platform Solution Architect Expert`, not `Microsoft Certified: Power
Platform Solution Architect Expert`. Guessing the string is the most common way
to get a non-matching achievement. Use the
[web editor](https://outskill.it/docs/validator) to read the exact stored value
rather than guessing.

A substring can sit inside a longer certification's name: `Cloud Native
Platform Engineer` (CNPE) is also in `Cloud Native Platform Engineering
Associate` (CNPA), so CNPA holders would unlock CNPE. Rule the longer name out
with `notContains`, a word only that name has:

```yaml
rule:
  op: HAS_BADGE
  matchBy: name_contains
  value: Cloud Native Platform Engineer
  notContains: Associate
```

`npm run lint:names` fails on any such overlap.

`matchBy` variants by source: `name_contains` (Credly, Microsoft, Trailhead
certs), `oracle_name_contains` (Oracle), `skilljar_name_contains` (Anthropic),
`credly_id` (an exact Credly badge id), `issuer_and_name` (Credly or Accredible
issuer + name).

The full grammar is 17 ops (see `achievement.schema.json`). Each op validates its
own payload, so a missing or misspelled field fails `npm run validate` with a
message naming the op:

- `HAS_BADGE`, the name/id matcher above
- `HAS_MSFT_APPLIED_SKILL`, `HAS_TRAILHEAD_SUPERBADGE`, `HAS_AGENTBLAZER`
  (`level: 1|2|3` plus `edition: "YYYY"`), for non-badge credentials
- `HAS_ALL_OF_BADGES` / `HAS_ANY_OF_BADGES`, chain other achievements by slug
  (combos; cycles are rejected at sync time)
- `COUNT_IN_CATEGORY`, takes `category` plus `atLeast`
- `MSFT_TRAINING_HOURS`, `MSFT_LEARNING_PATHS`, `MSFT_MODULES`,
  `TRAILHEAD_BADGES`, `TRAILHEAD_TRAILS`, counters taking `atLeast`
- `TRAILHEAD_RANK`, takes `atLeast:` a rank name (`Scout` up to `All Star Ranger`)
- `COMPLETED_CHALLENGE`, `PLATFORM_MILESTONE`, platform-side events. Maintainer
  territory: they only fire from in-app state, so a pull request cannot wire a
  new one up on its own.
- `AND` / `OR`, combinators taking `children:`

## Exam facts

Achievements in a certification category (`cloud`, `security`, `networking`,
`data`, `ai`, `business`, `backend`, `devops`, `github-certs`) can carry an
`exam:` block. People pick the exam from it when they plan one in the app, and
the public achievement page lists the facts. Only `vendor` is required; leave
out what you cannot source from the vendor's own exam page.

```yaml
exam:
  code: AZ-700
  certification: "Microsoft Certified: Azure Network Engineer Associate"
  title: "Designing and Implementing Microsoft Azure Networking Solutions"
  vendor: microsoft
  durationMinutes: 100
  deliveredBy: pearson-vue
  bookingUrl: https://learn.microsoft.com/en-us/credentials/certifications/exams/az-700/
```

| field | notes |
|---|---|
| `vendor` | required. One of the vendor ids in the schema (`microsoft`, `aws`, `google`, `linux-foundation`, `comptia`, and so on, or `other`) |
| `code` | the exam code, e.g. `AZ-700`, `SAP-C03` |
| `certification` | the official name of the certification the exam leads to |
| `title` | the official exam title, without the code |
| `durationMinutes` | the exam length the vendor publishes, without extra time |
| `deliveredBy` | `pearson-vue`, `psi`, `certiport`, `kryterion`, `examity`, `linux-foundation` or `vendor` |
| `bookingUrl` | the vendor's exam page, `https://` only |
| `requiresAnyOf` | slugs of certifications the vendor requires first; holding any one is enough |
| `betaUntil` | last day of the exam's beta, `"YYYY-MM-DD"`. A sitting up to that day is scored only after the beta closes, so "no result yet" is normal |
| `betaScoredOn` | the day the vendor released the beta's scores, `"YYYY-MM-DD"`. Microsoft releases every beta score for an exam on one day, so a credential dated that day was earned on the beta and one dated after the beta on any other day on the live exam. Not needed for AWS, which sends results during the beta |
| `betaFrom` | first day of the beta. Only needed when an older version of the exam ran under the same achievement before it, so a sitting before this day counts as that older exam |

## Resources ("how to earn this")

Optional `resources:` adds study links shown with the achievement:

```yaml
resources:
  - type: official          # official | guide | course | practice-exam | video | renewal
    label: Exam page
    url: https://example.com/exam
```

Max 20 entries; `url` must be http(s).

## Hidden until earned

`hiddenUntilEarned: true` keeps an achievement out of the app for everyone who does not
hold it: it is not in the list, not in the counts, not in the docs, and its
address answers "not found". Whoever earns it sees it from that moment, and so
does anyone who looks at their public profile. It is meant for feats of strength
you cannot plan for, such as helping to write an exam.

A combo that is not hidden until earned itself may not name one that is, because
its requirements would give it away. `npm run validate` checks that. This repo is
public, so the file itself can be read here by anyone.

## New exam versions

When a vendor replaces an exam with a new version of the same certification
(AWS SAP-C02 becomes SAP-C03), do not edit the old file into the new one, and do
not rename its slug. Holders of the old exam keep it:

1. On the old file, set `retiredAt` to the first day the new exam is sat.
2. Add a new file for the new exam. Its slug is the old slug plus the new exam
   code (`aws-solutions-architect-professional-sap-c03`), its `exam.code` and
   `certName` name the new exam, and it names the old file:

```yaml
supersedes:
  slug: aws-solutions-architect-professional   # the version it replaces
  from: "2026-11-17"                            # first day of the new exam
```

The title, description, points and rule may stay the same: it is one
certification, and `npm run lint:titles` lets linked versions share a title.

What the app does with the link:

- **Combos keep working.** A `HAS_ALL_OF_BADGES` / `HAS_ANY_OF_BADGES` rule that
  lists either version accepts both. A combo that lists the retired version asks
  newcomers for the new one, and its member count does not shrink.
- **`from` splits shared badge names.** When both versions issue a credential
  with the same name (AWS does on Credly), one issued on or after `from` is the
  new version's and an earlier one the old version's. Leave `from` out when the
  credentials have different names.
- **Renewing moves the points.** Someone who passes the new version keeps the
  old one as a Relic with 0 points, so one certification never scores twice.
  Until then their old version scores until it expires, and the renewals list
  tells them which exam renews it.
- **Category counts** (`COUNT_IN_CATEGORY`) count the versions once.

`npm run validate` checks that the `supersedes` target exists, that only one
file supersedes it, and that the links do not loop.

## Series (display stacking)

A `series:` block collapses related achievements into one display row in the
app. It is **display-only**: each member remains its own independent achievement
and Unlock; points and counts are not affected.

### Fields

| field | required | notes |
|---|---|---|
| `key` | yes | shared identifier across all members of the series (kebab-case) |
| `kind` | yes | `edition` or `tier` (see below) |
| `label` | yes | shared human-readable name shown as the group heading |
| `edition` | if kind=edition | distinguishes this member within the group (e.g. `"2025"`) |
| `tier` | if kind=tier | integer position in the ladder, starting at 1 |
| `tierLabel` | no | short label shown on the rung (e.g. `"10 trails"`) |

All members of the same `key` **must** share the same `kind` and the same
`label`. CI enforces this.

### Kind: edition

Use `edition` when the same achievement recurs across seasons or years. The app
collapses only the *earned* members into a stacked-badge deck. Rarity is shared
across the group.

```yaml
# agentblazer-legend-2025.yaml
series:
  key: agentblazer-legend
  kind: edition
  label: "Blazer of Glory"
  edition: "2025"

# agentblazer-legend-2026.yaml
series:
  key: agentblazer-legend
  kind: edition
  label: "Blazer of Glory"
  edition: "2026"
```

Every member must have a unique `edition` value within the series. CI errors on
duplicates.

### Kind: tier

Use `tier` when the achievements form a progression ladder (earn a higher rung
to supersede the lower ones). The app collapses *all* rungs into one medal-ladder
card; the displayed rarity tracks the highest rung the user has earned.

```yaml
# trailhead-10-trails.yaml
series:
  key: trailhead-trails
  kind: tier
  label: "Trailhead Trails"
  tier: 1
  tierLabel: "10 trails"

# trailhead-25-trails.yaml
series:
  key: trailhead-trails
  kind: tier
  label: "Trailhead Trails"
  tier: 2
  tierLabel: "25 trails"

# trailhead-50-trails.yaml
series:
  key: trailhead-trails
  kind: tier
  label: "Trailhead Trails"
  tier: 3
  tierLabel: "50 trails"
```

Tiers must be unique integers, starting at 1, with no gaps. CI errors on
duplicates, gaps, or a lowest tier other than 1. A series may start with a
single member (CI warns but does not fail).

### Invariants enforced by CI (`scripts/lint-series.mjs`)

| rule | severity |
|---|---|
| all members share the same `kind` | ERROR |
| all members share the same `label` | ERROR |
| edition series: all `edition` values are unique | ERROR |
| tier series: all `tier` values are unique | ERROR |
| tier series: tiers start at 1 with no gaps | ERROR |
| series has only 1 member | warn |

### A note on schema fields

`series` is already live, so you can use it in a pull request today with no
coordination. That is worth stating only because it was not always true: any
*new* schema field has to reach the deployed app before catalog files can use it,
or the sync rejects them. That ordering is a maintainer concern, documented in
[MAINTAINERS.md](./MAINTAINERS.md). If `npm run validate` accepts your file, the
field is deployed.

## Writing the title and description

Titles are jokes. Descriptions say what the credential actually is and then land
a dry kicker:

```yaml
title: "The Master of Unsealing"
description: >
  HashiCorp Certified: Vault Associate. Secrets management, dynamic
  credentials, and encryption as a service. You haven't hardcoded an API
  key since, and you'd rather not talk about before.
```

The joke is at the expense of the certification, the vendor, or the culture of
collecting badges. Never at the expense of the person who earned it, who is
going to see this on their own profile.

`npm run lint:titles` flags duplicate titles and formulas that have been worn
out, so the fourth "...Whisperer" gets caught. One thing to know about it: it
judges your title **against the whole catalog**, not just your file. If it fails
naming seven files you have never touched, you have tipped a group past the
threshold; rename yours and it goes green.

## Opening a pull request

1. Add your file at `achievements/<category>/<slug>.yaml`. The web editor's
   "Open a pull request" button does this for you, including the fork.
2. Run `npm run check` locally.
3. CI must be green before a maintainer can merge. It runs exactly what
   `npm run check` runs, plus a change-impact summary that flags any edit to an
   achievement people already hold.
4. A maintainer reviews and merges. On merge, the sync picks it up.

The review is mostly about one thing: whether `value` matches what the validator
actually stores. A needle that is too loose unlocks the achievement for people
who never earned the credential, and one that is too tight silently drops it for
everyone who did. Check it against the
[web editor](https://outskill.it/docs/validator) rather than against the badge
image, and say in the pull request that you did.

## Licensing your contribution

This repo is [MIT](./LICENSE). Opening a pull request means you are fine with
your contribution going out under that license. If you are pasting a
certification's official description verbatim, do not; write your own, both
because of copyright and because the house style is funnier.

Thanks for contributing.
