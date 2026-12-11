# Security policy

## Reporting a vulnerability

Do not post details in an issue, pull request or public channel. Report
privately to a titantf organization owner (direct message on GitHub, or on
the titan.tf Discord, https://titan.tf/discord). Include what is affected,
how to reproduce it and the impact you expect. We acknowledge reports within
3 working days.

## Secrets

- Secrets never go into git. Runtime secrets live in each app's gitignored
  `.env` (validated by `.env.schema`, see docs/DEVELOPMENT.md "Setup") or in GitHub
  Actions secrets; game servers keep theirs in gitignored config files
  (`configs/titan/api.cfg`, `configs/titan/secrets.cfg`; copy the
  `*.example.cfg`).
- CI runs gitleaks on every pull request and on every push to `main`. A
  leaked secret is **rotated first**, then removed from the tree.


## Supported versions

Only the `main` branch and what is deployed from it receive fixes.
