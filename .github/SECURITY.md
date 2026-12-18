# Security

## Reporting something

Use GitHub's **[Report a vulnerability](https://github.com/vanBearlow/outskill.it.catalog/security/advisories/new)**
button on this repo. That opens a private thread. If you would rather use email,
<contact@outskill.it> works.

Please do not open a public issue for a security problem. Everything in this
repo is public by design, but the app it feeds is not, and a public issue is a
public head start.

Do not run automated scanners against outskill.it. There is nothing to find that
a report would not get you faster, and the traffic is indistinguishable from an
attack.

You will get a reply within a few days. This is a small project, not a vendor
with a rotation, so expect a human rather than a ticket number.

## What is worth reporting

This repo is data: YAML files describing achievements, plus the CI that checks
them. The interesting reports are the ones where that data becomes a lever on
something else:

- A pull request that could get arbitrary code running in CI, or that could
  reach anything the workflow token should not reach.
- A `rule` shape that CI accepts but that unlocks achievements nobody earned,
  or that silently strips them from people who did.
- Anything in the sync path (`push` to `main` becomes a live catalog update)
  that can be triggered without merging a reviewed pull request.
- A dependency in `package.json` with a known advisory that actually affects
  these scripts.

Findings about the app itself (auth, credential validators, the vaults, the
Proving Grounds challenges) belong in the same private channel, not in an issue
here.

## What is not a vulnerability

- **Badge art hotlinked from vendor CDNs.** `imageUrl` points at Credly,
  Microsoft, Salesforce and Oracle on purpose. Those are the issuers' own public
  badge images.
- **Achievement rules being readable.** The whole point of a public catalog is
  that you can see exactly what a badge requires before you go earn it. Knowing
  the rule does not get you the credential, and the app verifies against the
  issuer, not against this file.
- **The Proving Grounds challenges having published descriptions.** Those
  describe the technique because the technique is the lesson. The flags are not
  here.
- **A missing achievement, a wrong `value`, or a dead badge image.** Those are
  bugs. [Open an issue](https://github.com/vanBearlow/outskill.it.catalog/issues/new/choose).

## Scope

Only this repo and the outskill.it app. Not the certification vendors, not
Credly, not GitHub.
