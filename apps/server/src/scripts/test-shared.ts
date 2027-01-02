// `bun src/scripts/test-shared.ts [bun test args…]`: server tests in one process
// that loads the modules once (testing/shared-process.ts), about 3 times faster
// than `--isolate` (#966). Only that first run is shared: every file that failed in it
// runs again with `--isolate`, and that run decides. So does every file that is not
// in its report: one that stops while it loads has no tests there, not a failure.
// When the first run ends without naming its failed files (a crash, or a hang of
// 8 minutes), all of them run again.
//   `--shard=2/12` is this script's own: the slow files are spread over the shards
// by their seconds, so that they end at about the same time (#991), and every file
// keeps its shard when others come or go (#7103).
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Glob, spawn } from "bun";

const LIMIT_MS = 8 * 60_000;
const SUITE = /<testsuite\b[^>]*>/g;
const FILE = /\bfile="([^"]+)"/;
const FAILED = /\bfailures="[1-9]/;
const LOAD_ERROR = "# Unhandled error between tests";
const TEST_PATH = /^(?:\.\/)?(.+\.test\.tsx?)$/;
const FAIL_LINE = /^\(fail\)/gm;
/** On GitHub, bun prints the output of each test file under this line. */
const FILE_GROUP = /^##\[group\](?:\.\/)?(.+\.test\.tsx?):$/gm;
const GROUP_LINE = /^##\[(?:group\](?:\.\/)?(.+\.test\.tsx?):|endgroup\])$/;
/** The last line of a run that got to its end. */
const RUN_END = /^Ran \d+ tests? across \d+ files?\./m;
const TEST = ["bun", "src/scripts/test-run.ts", "bun", "test"];

/** The test files in a report of `bun test --reporter=junit`, or only those with a failure. */
function reportedFiles(report: string, onlyFailed: boolean): Set<string> {
	const files = new Set<string>();
	for (const [suite] of report.matchAll(SUITE)) {
		const path = FILE.exec(suite)?.[1];
		if (path && (!onlyFailed || FAILED.test(suite))) {
			files.add(path);
		}
	}
	return files;
}

/** The test files with a failure in a report of `bun test --reporter=junit`. */
export function failedFiles(report: string): string[] {
	return [...reportedFiles(report, true)].sort();
}

/**
 * The test files that `output` shows, or only those with a failed test: after an
 * error outside a test bun may leave no report. None for a run that was cut off.
 */
function printedFiles(output: string, onlyFailed: boolean): Set<string> {
	const files = new Set<string>();
	if (!RUN_END.test(output)) {
		return files;
	}
	let path: string | undefined;
	for (const line of output.split("\n")) {
		const header = GROUP_LINE.exec(line);
		if (header) {
			[, path] = header;
		} else if (path && (!onlyFailed || line.startsWith("(fail)"))) {
			files.add(path);
		}
	}
	return files;
}

/**
 * The test files named in `args` that neither the report nor the output has: none
 * of their tests ran.
 */
export function lostFiles(
	report: string,
	args: readonly string[],
	output = ""
): string[] {
	const ran = reportedFiles(report, false).union(printedFiles(output, false));
	const named = args.flatMap((arg) => TEST_PATH.exec(arg)?.[1] ?? []);
	return [...new Set(named)].filter((path) => !ran.has(path)).sort();
}

/**
 * The files whose output has an error outside a test, such as a test that goes on
 * after its time limit; null when an error is not under a file's name.
 */
export function filesWithLooseError(output: string): string[] | null {
	const files = new Set<string>();
	let from = output.indexOf(LOAD_ERROR);
	while (from !== -1) {
		const path = [...output.slice(0, from).matchAll(FILE_GROUP)].at(-1)?.[1];
		if (!path) {
			return null;
		}
		files.add(path);
		from = output.indexOf(LOAD_ERROR, from + LOAD_ERROR.length);
	}
	return [...files];
}

/** Arguments of the run that decides, null when the shared run was clean. */
export function secondRun(
	code: number | null,
	report: string,
	args: readonly string[],
	output = ""
): string[] | null {
	if (code === 0) {
		return null;
	}
	const lost = lostFiles(report, args, output);
	const loose = filesWithLooseError(output);
	// An error outside a test that no named file accounts for: any file may have it.
	const unnamed = loose === null && lost.length === 0;
	const named = [
		...failedFiles(report),
		...printedFiles(output, true),
		...lost,
		...(loose ?? []),
	];
	const files = code === 1 && !unnamed ? [...new Set(named)].sort() : [];
	return files.length > 0 ? files.map((f) => `./${f}`) : [...args];
}

const SHARD = /^--shard=(\d+)\/(\d+)$/;
const IGNORE = "--path-ignore-patterns=";
/** Any text: this one makes the 12 shards of a trial and the 15 of ci.yml about equally long. */
const SALT = "11109";
/**
 * Seconds of the slow files on CI (green runs of 27 December 2026); any other file takes about
 * one. Only the balance depends on it: an old number or a missing file makes one shard longer,
 * no test is left out.
 */
const SLOW: Readonly<Record<string, number>> = {
	"src/jobs/jobs-smoke.test.ts": 23,
	"src/jobs/live.test.ts": 12,
	"src/lib/indexes.test.ts": 6,
	"src/routes/admin/access.routes.test.ts": 10,
	"src/routes/admin/account-moves.routes.test.ts": 9,
	"src/routes/casino.test.ts": 6,
	"src/routes/gallery-submissions-admin.routes.test.ts": 6,
	"src/routes/game/long-poll.routes.test.ts": 16,
	"src/routes/guilds-rival-cups.test.ts": 10,
	"src/routes/live.routes.test.ts": 6,
	"src/routes/progression/hub-packs.test.ts": 5,
	"src/server-process.test.ts": 15,
	"src/services/admin/account-moves/sweep.test.ts": 10,
	"src/services/casino/giveaway.test.ts": 11,
	"src/services/challenges/community-payout.test.ts": 6,
	"src/services/challenges/santa-hat-to-pack.test.ts": 9,
	"src/services/game/challenges-contracts/challenges-contracts.test.ts": 7,
	"src/services/game/challenges-contracts/mvm-packs.test.ts": 9,
	"src/services/game/challenges-contracts/new-year-run.test.ts": 8,
	"src/services/game/challenges-contracts/pet-week-edges.test.ts": 11,
	"src/services/game/challenges-contracts/pet-week-run.test.ts": 5,
	"src/services/game/core/motd-revoke.test.ts": 11,
	"src/services/game/core/motd-signin.test.ts": 9,
	"src/services/game/player-menus/cards.test.ts": 6,
	"src/services/game/player-menus/crafting.test.ts": 7,
	"src/services/game/player-menus/santa.test.ts": 6,
	"src/services/game/presentation-gamemodes/mvm-record-rewards.test.ts": 13,
	"src/services/game/presentation-gamemodes/mvm-short-missions.test.ts": 16,
	"src/services/game/quests-law/missions-scale.test.ts": 6,
	"src/services/game/quests-law/team-contract-runs.test.ts": 7,
	"src/services/game/server-admin/staff-call.test.ts": 5,
	"src/services/game/win-run/win-run.test.ts": 7,
	"src/services/hunt/take-back.test.ts": 5,
	"src/services/inventory/list-inventory.test.ts": 8,
	"src/services/maps/stills/sources.test.ts": 9,
	"src/services/player-contracts/bonus-credits.test.ts": 8,
	"src/services/retention/sweep-run.test.ts": 11,
	"src/services/secret-santa/secret-santa-gifts.test.ts": 6,
};

/**
 * The files of shard `index` (from 1) of `count`; each file is in exactly one shard.
 * Which one follows from its path and `seconds` alone, never from the other files: the
 * groups of a trial are tested with different other trials (scripts/ci/trial-mates.ts),
 * so each sees another list, and a file that moved could run in none of them (#7103).
 */
export function shardFiles(
	files: readonly string[],
	index: number,
	count: number,
	seconds: Readonly<Record<string, number>> = SLOW
): string[] {
	if (!(index >= 1 && index <= count)) {
		throw new Error(`There is no shard ${index} of ${count}`);
	}
	// Every file of `seconds`, also one that is not in `files`: the others stay where they are.
	const slow = new Map<string, number>();
	const totals = Array.from({ length: count }, () => 0);
	const slowestFirst = Object.keys(seconds)
		.sort()
		.sort((a, b) => (seconds[b] ?? 0) - (seconds[a] ?? 0));
	for (const path of slowestFirst) {
		const least = totals.indexOf(Math.min(...totals));
		slow.set(path, least);
		totals[least] = (totals[least] ?? 0) + (seconds[path] ?? 0);
	}
	const shardOf = (path: string) =>
		slow.get(path) ??
		createHash("sha256").update(`${SALT}:${path}`).digest().readUInt32BE(0) %
			count;
	return files.filter((path) => shardOf(path) === index - 1).sort();
}

/** `args` with `--shard` replaced by the paths of its files. */
function withShardFiles(args: readonly string[]): string[] {
	const shard = args.map((arg) => SHARD.exec(arg)).find(Boolean);
	if (!shard) {
		return [...args];
	}
	const ignored = args
		.filter((arg) => arg.startsWith(IGNORE))
		.map((arg) => new Glob(arg.slice(IGNORE.length)));
	const files = [...new Glob("**/*.test.{ts,tsx}").scanSync()]
		.map((path) => path.replaceAll("\\", "/"))
		.filter(
			(path) =>
				!(path.includes("node_modules/") || ignored.some((g) => g.match(path)))
		);
	const own = shardFiles(files, Number(shard[1]), Number(shard[2]));
	console.log(`${own.length} of ${files.length} test files`);
	return [
		...args.filter((arg) => !(SHARD.test(arg) || arg.startsWith(IGNORE))),
		...own.map((path) => `./${path}`),
	];
}

async function main(given: string[]): Promise<number> {
	const args = withShardFiles(given);
	const out = join(tmpdir(), `test-shared-${process.pid}.xml`);
	const shared = spawn(
		[
			...TEST,
			"--timeout",
			"30000",
			"--reporter=junit",
			`--reporter-outfile=${out}`,
			...args,
		],
		{
			env: { ...process.env, HYPE_TEST_SHARED: "1" },
			stderr: "pipe",
			stdout: "pipe",
			timeout: LIMIT_MS,
		}
	);
	const [stdout, stderr, code] = await Promise.all([
		new Response(shared.stdout).text(),
		new Response(shared.stderr).text(),
		shared.exited,
	]);
	// Not "(fail)": the job lists those lines, and only the second run's count.
	console.log((stdout + stderr).replace(FAIL_LINE, "(runs again)"));
	let report = "";
	try {
		report = readFileSync(out, "utf8");
		rmSync(out);
	} catch {
		// No report: the run ended before its end.
	}
	const again = secondRun(code, report, args, stdout + stderr);
	if (!again) {
		return 0;
	}
	console.log(
		`One process: exit ${code}. Again with --isolate: ${again.join(" ")}`
	);
	const alone = spawn([...TEST, "--isolate", "--timeout", "30000", ...again], {
		stdio: ["inherit", "inherit", "inherit"],
	});
	return (await alone.exited) ?? 1;
}

if (import.meta.main) {
	process.exit(await main(process.argv.slice(2)));
}
