// File-length check (CONTRIBUTING.md "File length").
//
//   bun run check:lines            every tracked file in the working tree
//   bun run check:lines --fix      same, then rewrite the baseline: lower
//                                  shrunk entries, drop stale ones (never adds)
//   bun scripts/file-lines/cli.ts --staged
//                                  the Husky pre-commit hook: staged files
//                                  only; tightens and stages the baseline
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASELINE_PATH } from "./config";
import { ROOT, readBaseline, stage, stagedFiles, trackedFiles } from "./git";
import type { Baseline } from "./rule";
import { formatBaseline, judge, report, staleEntries } from "./rule";

const sameBaseline = (a: Baseline, b: Baseline) =>
	JSON.stringify(a) === JSON.stringify(b);

const writeBaseline = (baseline: Baseline) =>
	writeFileSync(join(ROOT, BASELINE_PATH), formatBaseline(baseline));

function checkStaged(): number {
	const baseline = readBaseline("index");
	const { deleted, files } = stagedFiles();
	const { next, offenders } = judge(files, deleted, baseline);
	if (offenders.length > 0) {
		console.error(report(offenders));
		return 1;
	}
	if (!sameBaseline(next, baseline)) {
		if (!sameBaseline(readBaseline("disk"), baseline)) {
			console.error(
				`${BASELINE_PATH} has unstaged edits. Stage or drop them, then commit again.`
			);
			return 1;
		}
		writeBaseline(next);
		stage(BASELINE_PATH);
		console.log(
			`${BASELINE_PATH} updated for the long files you shrank, moved or deleted.`
		);
	}
	return 0;
}

function checkAll(fix: boolean): number {
	const baseline = readBaseline("disk");
	const files = trackedFiles();
	const { next, offenders } = judge(files, [], baseline);
	const stale = staleEntries(files, baseline);
	if (fix) {
		const pruned = Object.fromEntries(
			Object.entries(next).filter(([path]) => !stale.includes(path))
		);
		if (!sameBaseline(pruned, baseline)) {
			writeBaseline(pruned);
			console.log(`${BASELINE_PATH} rewritten.`);
		}
	} else if (stale.length > 0) {
		console.error(
			[
				`${BASELINE_PATH} lists files that are gone or under the limit:`,
				...stale.map((path) => `  ${path}`),
				"Run `bun run check:lines --fix` to drop them.",
			].join("\n")
		);
	}
	if (offenders.length > 0) {
		console.error(report(offenders));
	}
	const failed = offenders.length > 0 || (!fix && stale.length > 0);
	if (!failed) {
		console.log(
			`File length OK: ${files.length} files, ${Object.keys(fix ? readBaseline("disk") : baseline).length} legacy files may only shrink.`
		);
	}
	return failed ? 1 : 0;
}

const args = new Set(process.argv.slice(2).map((arg) => arg.trim()));
process.exit(
	args.has("--staged") ? checkStaged() : checkAll(args.has("--fix"))
);
