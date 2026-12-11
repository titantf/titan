# Contributing

1. Read [docs/CONVENTIONS.md](docs/CONVENTIONS.md) (architecture and code
   standards), [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (setup, env files,
   scripts) and [docs/TESTING.md](docs/TESTING.md) (demo data, sessions,
   Playwright).
2. Branch from `main`; open a pull request. Pull requests are squash-merged
   and the branch is deleted after merge (docs/ops/ci.md).
3. Before pushing: `bun run check`, `bun run check-types`,
   `bun run check:hygiene` and the tests of the packages you touched
   (`bun run test`, or `bun run test:e2e` for UI flows).
4. The required check is **CI OK** (ci.yml). It must be green.
   `bun install` sets up a Husky pre-commit hook (see "File length").
5. Never commit secrets, `.env` files, game server credentials, compiled
   plugins outside `game/vendor/plugins.json`, or third-party binaries (they
   come from `game/vendor/lock.json`). See [SECURITY.md](SECURITY.md).

## File length

Every tracked text file stays under **500 lines**. Split a long file by
responsibility: one concern per file, repeated logic in one shared helper,
each type and schema in one place. Never cut a file at a line count.

- **Pre-commit hook**: `.husky/pre-commit` checks the staged version of each
  file you commit and blocks the commit when one is too long.
- **Full check**: `bun run check:lines` checks every tracked file, and
  `bun run check:hygiene` runs the same check, so a commit made without the
  hook still fails the checks.
- **Files that were already long**: they are listed with their line count in
  `scripts/file-lines/baseline.json`. They may shrink but never grow. The hook
  lowers an entry when you shrink its file, moves it when you rename the file
  and drops it once the file is under 500 lines. Never add an entry by hand.
- **Not counted**: lockfiles, generated output, vendored third-party code,
  game data tables (a plugin's `*_data.sp` files included, which may hold
  table declarations only), the old-site archive and the superseded
  `scripting/legacy` plugin tree, as listed with a reason in
  `scripts/file-lines/config.ts`. To change generated output, change its
  generator.
