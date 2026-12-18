## Summary

<!-- One line: what is being added, changed or removed, and why. -->

<!-- New here? See CONTRIBUTING.md. The easiest path is the web editor
     (https://outskill.it/docs/validator), which reads your real credential and
     generates a valid file for you. -->

## Checklist

- [ ] `npm run check` passes locally
- [ ] The `rule` `value` matches what the validator actually **stores**, verified
      with the [web editor](https://outskill.it/docs/validator) rather than read
      off the badge image
- [ ] Each new file lives at `achievements/<category>/<slug>.yaml`, with the
      filename equal to `slug` and the folder equal to `category`
- [ ] The slug is the certification's name or acronym, not the themed title
- [ ] Any slugs referenced by `HAS_ALL_OF_BADGES` / `HAS_ANY_OF_BADGES` exist in
      this pull request or already in `main`, with no cycles
- [ ] If this adds to `github-certs`, `aws-skills`, `msft-applied-skills`,
      `gcp-skill-badges` or `salesforce-superbadges`, I ran `npm run combos` and
      committed the regenerated combo file

## Does this touch an achievement that already exists?

<!-- Delete this section if you are only ADDING new achievements.

     Editing an existing one can affect people who already hold it: renaming a
     slug resets their unlock, adding retiredAt stops new people earning it,
     and changing a rule can either mass-unlock it or silently take it away.
     CI posts a change-impact summary on this pull request listing exactly what
     it sees. If that is intentional, say so here and say why. -->
