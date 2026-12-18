# inactive

A holding pen. Nothing in here is live.

These are drafted achievements that are not in the catalog: mostly Salesforce and
MuleSoft credentials that were written up before there was a working way to
verify them, or before anyone was convinced the category earned its place. They
sit here instead of in git history because they are finished work waiting on a
decision, and rewriting them from scratch later would be a waste.

Two things follow from "not live":

- **The app never sees these files.** The sync only reads `achievements/`.
- **CI does not check them.** They are not validated against
  `achievement.schema.json`, their filenames are not checked against their slugs,
  and some may reference categories or a schema shape that no longer exists.
  Assume they are stale.

To bring one in, move it to `achievements/<category>/<slug>.yaml`, then run
`npm run check` and fix whatever it complains about. Treat it as a draft rather
than a finished file: the schema has moved since most of these were written.

Adding new things here is maintainer territory. If you want a credential in the
catalog, put it in `achievements/` and open a pull request against that. See
[CONTRIBUTING.md](../CONTRIBUTING.md).
