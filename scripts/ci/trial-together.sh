#!/usr/bin/env bash
# One check of try.yml on this change and those of the trials in MATES, which
# trial-mates.ts has put in the folder (#991): trial-together.sh <command>
# Passed: the output together=1 and together.txt, the artifact that tells the other
# trials; the job has nothing left to do (TRIAL_DONE). Failed: the folder goes back to
# this change alone, for the steps after it, and nothing is said about the others.
# Run from a copy of this folder outside the repository. Needs PATCH, like apply-patch.sh.
set -euo pipefail
here=$(dirname "$0") log="$RUNNER_TEMP/together.txt"
echo "Checked together with the trials $MATES"
if { bun install --frozen-lockfile && bash -euo pipefail -c "$1"; } > "$log" 2>&1; then
  cat "$log"
  echo "Tested together: this change and those of the trials $MATES" | tee "$log"
  echo "together=1" >> "$GITHUB_OUTPUT"
  echo "TRIAL_DONE=1" >> "$GITHUB_ENV"
  exit 0
fi
echo "Together with the trials $MATES something failed. It can be their change: now this one alone."
grep -E '^\(fail\)|^::error|error TS[0-9]|Error:' "$log" | sort -u | head -30 | sed 's/^/  together: /' || true
git reset -q --hard && git clean -fdq
bash "$here/apply-patch.sh" "$PATCH"
