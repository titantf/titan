#!/usr/bin/env bash
# The game plugins and their contract, for try.yml (#991):
#   check-plugins.sh          all parts; goes on after one that fails, and names them at the end
#   check-plugins.sh <part>   one part, for trial-together.sh
# ci.yml and game.yml have the same checks as steps. Run from the top of the repository, after
# bun install, with MongoDB up (the game tests). A trial runs main's copy, for the commit it
# starts from may not have this file; one that has it uses its own.
set -euo pipefail
own=scripts/ci/check-plugins.sh
if [ -f "$own" ] && ! cmp -s "$0" "$own"; then exec bash "$own" "$@"; fi

PARTS=(compile server-plugins plugin-tests lint server-scripts collisions includes tests contract)
scripting=$PWD/.sm/addons/sourcemod/scripting

sourcemod() { # the pinned compiler in .sm, checksummed; again when a change pins another
  cmp -s game/vendor/lock.json .sm/lock.json && return
  rm -rf .sm
  game/scripts/vendor.sh fetch compiler .sm
  cp game/vendor/lock.json .sm/lock.json
}

check() { # <part>
  case "$1" in
    compile) # SM 1.12, warnings as errors, each on its own
      sourcemod
      rm -rf build/game/plugins
      SPCOMP=$scripting/spcomp64 SM_INCLUDE=$scripting/include \
        scripts/game/compile.sh --each-standalone --version 0.0.0-ci --commit "$(git rev-parse HEAD)"
      ;;
    server-plugins)
      sourcemod
      game/scripts/compile-server-plugins.sh "$scripting/spcomp64" build/game/server-plugins
      ;;
    plugin-tests) # they run inside a TF2 server, by hand (plugin-tests.yml): here a broken one is seen (#2832)
      sourcemod
      bash game/scripts/compile-plugin-tests.sh "$scripting/spcomp64"
      ;;
    lint) scripts/game/lint.sh ;;
    server-scripts) # four at once: the longest takes 12 of their 28 seconds (#2980)
      # shellcheck disable=SC2016 # sh fills these in
      printf '%s\n' game/server/*_test.py |
        xargs -P 4 -I {} sh -c 'said=$(python3 {} 2>&1); code=$?; printf "== %s\n%s\n" {} "$said"; exit $code'
      ;;
    collisions) # plugin names, with stock SourceMod
      sourcemod
      bun run game:collisions --stock .sm/addons/sourcemod/scripting
      ;;
    includes) # vendored includes reachable
      sourcemod
      bun run game:includes --sm-include .sm/addons/sourcemod/scripting/include
      ;;
    tests) # those of our Slender Fortress changes read its source (#1737)
      game/scripts/fetch-sf2.sh
      bun run game:test
      ;;
    contract)
      bun run --cwd packages/game-contract check
      bun run --cwd packages/game-contract docs:check
      bun run --cwd packages/game-contract sp:check
      bun test --cwd packages/game-contract src
      ;;
    *)
      echo "usage: check-plugins.sh [${PARTS[*]}]" >&2
      exit 2
      ;;
  esac
}

if [ $# -gt 0 ]; then
  check "$1"
  exit
fi
failed=()
for part in "${PARTS[@]}"; do
  echo "::group::$part"
  bash "$0" "$part" || failed+=("$part")
  echo "::endgroup::"
done
if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error title=Game plugins::Failed: ${failed[*]} (open these groups in the log)"
  exit 1
fi
