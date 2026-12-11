#!/usr/bin/env bash
# CI/local entry point (docs/game/ARCHITECTURE.md §14.2): see game/scripts/compile.sh.
exec "$(dirname "${BASH_SOURCE[0]}")/../../game/scripts/compile.sh" "$@"
