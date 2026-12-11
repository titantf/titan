# Agent notes

Start with [CONTRIBUTING.md](CONTRIBUTING.md): conventions, checks and the
file length rule. Each app may add its own AGENTS.md (apps/web has one for
its Next.js version).

## Browser support

This project's Baseline target is Baseline Widely available. apps/web
declares it as its browserslist (`baseline widely available`), so the build
targets the same browsers the code assumes.
Features newer than that (interpolate-size, field-sizing and the like) are
progressive enhancement only, with a working fallback.
