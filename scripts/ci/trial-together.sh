#!/usr/bin/env bash
# One check of try.yml on this change and those of the trials that trial-mates.ts has put
# in the folder with it (#991): trial-together.sh <command>...
# Passed: pass1=, pass2= and so on are the trials that passed along, for the artifacts that
# tell them (together.txt); the job has nothing left to do (TRIAL_DONE).
# Failed: what failed runs again for each change alone, on the commit it starts from. All
# the rest has passed with every change in the folder, so a change that passes this too has
# passed. One bad change used to cost all four their result: 1 in 5 is bad, so that was
# most of the time. EACH says what runs again:
#   tests     the test files that failed (failed-tests.ts)
#   commands  the commands that failed
#   nothing   (the build: it takes as long as the whole job)
# When this change does not pass, or the log does not say what failed, the folder goes
# back to this change alone and the steps after this one check all of it, as without others.
# Run from a copy of this folder outside the repository. Needs PATCH, like apply-patch.sh.
set -euo pipefail
here=$(dirname "$0") log="$RUNNER_TEMP/together.txt" list="$RUNNER_TEMP/again.txt"
mapfile -t mates < "$RUNNER_TEMP/mates.txt" # <run> <base>:<blob>
ids="${mates[*]%% *}"

alone() { # <base>:<blob>: the folder with one change
  git reset -q --hard && git clean -fdq && bash "$here/apply-patch.sh" "$1"
}
again() { # <base>:<blob>: what failed, with this change alone
  alone "$1" && bun install --frozen-lockfile || return 1
  [ "$EACH" != tests ] || { bun "$here/failed-tests.ts" run "$list"; return; }
  local command
  for command in "${failed[@]}"; do bash -euo pipefail -c "$command" || return 1; done
}
passed() { # <run>...: these trials have passed along
  local n=0 id
  for id in "$@"; do n=$((n + 1)); echo "pass$n=$id" >> "$GITHUB_OUTPUT"; done
}
finish() { # <text>: this change has passed
  echo "$1" | tee "$log"
  echo "TRIAL_DONE=1" >> "$GITHUB_ENV"
  exit 0
}

echo "Checked together with the trials $ids"
failed=()
if bun install --frozen-lockfile > "$log" 2>&1; then
  for command in "$@"; do
    bash -euo pipefail -c "$command" >> "$log" 2>&1 || failed+=("$command")
  done
  if [ "${#failed[@]}" -eq 0 ]; then
    cat "$log"
    # shellcheck disable=SC2086 # one word per trial
    passed $ids
    finish "Tested together: this change and those of the trials $ids"
  fi
else
  EACH=""
fi
echo "Together something failed:"
grep -E '^\(fail\)|^::error|error TS[0-9]|Error:' "$log" | sort -u | head -30 | sed 's/^/  together: /' || true

if [ "${EACH:-}" = tests ]; then
  if bun "$here/failed-tests.ts" find "$log" > "$list"; then
    echo "Again for each change alone:"
    cat "$list"
  else
    echo "The log does not name every test that failed"
    EACH=""
  fi
fi
if [ -n "${EACH:-}" ]; then
  good=()
  for mate in "${mates[@]}"; do
    if again "${mate#* }" > "$RUNNER_TEMP/alone.log" 2>&1; then
      good+=("${mate%% *}")
      echo "  trial ${mate%% *}: passes"
    else
      echo "  trial ${mate%% *}: fails, or does not say; its own job looks at it"
    fi
  done
  echo "Tested together: trials of this group that passed: ${good[*]:-none}" > "$log"
  passed "${good[@]}"
  if again "$PATCH" > "$RUNNER_TEMP/alone.log" 2>&1; then
    finish "Tested together, and what failed again with this change alone: it passes. Of the trials $ids: ${good[*]:-none}"
  fi
  echo "This change fails there too. Now all of it, with this change alone."
fi
alone "$PATCH"
