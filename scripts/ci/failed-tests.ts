// The test files that failed in a log of test-group.sh, and those files again (#991). When
// trials fail that were checked together, trial-together.sh asks each change on its own
// for these files only: all others have passed with every change in the folder.
//
//   bun failed-tests.ts find <log>    prints "<package folder> <file>" per line
//   bun failed-tests.ts run <list>    runs them in this folder; exit 0: none failed
//
// `find` ends with 1 when the log does not name everything that failed (a run that broke
// off, an error outside a test, a part without tests): then only all tests can tell.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

/** In a job's log as read from GitHub, `::group::` is `##[group]`. */
const PART =
	/^(?:::group::|##\[group\])((?:MongoDB|Query plans|Security|Tests \(|Route access|Server ).*)$/;
const PART_FAILED = /^(?:::error::|##\[error\])(.+) failed$/;
const ERROR = /^(?:::error::|##\[error\])/;
const FILE = /^(?:::group::|##\[group\])(\S+\.test\.tsx?):$/;
const END = /^(?:::endgroup::|##\[endgroup\])/;
const FAILED = /^\(fail\) /;
const COUNT = /^ *(\d+) fail$/;
const ERRORS = /^ *\d+ errors?$/;
const START = /^bun test v\d/;
const RAN = /^Ran \d+ tests? across \d+ files?\./;
/** test-shared.ts: the first run was not clean, the run after this line decides. */
const AGAIN = /^One process: exit \S+\. Again with --isolate: /;
/** turbo's list of the packages whose tests failed. */
const TASKS = /^ *Failed: +(.+)$/;
const FLAGS = /^bun test((?: --\S+(?: \d+)?)*)(?: |$)/;

const SERVER = "apps/server";

/** The failed files of one part, or null when its log does not name them all. */
function filesOf(lines: string[]): string[] | null {
	const files = new Set<string>();
	let file: string | null = null;
	let [open, seen, redRuns, redTasks] = [0, 0, 0, 0];
	for (const line of lines) {
		const opened = FILE.exec(line)?.[1];
		const count = COUNT.exec(line)?.[1];
		const tasks = TASKS.exec(line)?.[1];
		if (opened) {
			file = opened;
		} else if (END.test(line)) {
			file = null;
		} else if (START.test(line)) {
			open += 1;
			seen = 0;
		} else if (RAN.test(line)) {
			open -= 1;
		} else if (FAILED.test(line) && file) {
			files.add(file);
			seen += 1;
		} else if (count !== undefined && Number(count) > 0) {
			redRuns += 1;
			if (Number(count) !== seen) {
				return null;
			}
		} else if (ERRORS.test(line)) {
			return null;
		} else if (tasks) {
			redTasks = tasks.split(",").length;
		}
	}
	const whole = open === 0 && files.size > 0;
	return whole && (redTasks === 0 || redTasks === redRuns) ? [...files] : null;
}

/** The files that failed, as the log names them: from the folder of their package. */
export function failedFiles(log: string): string[] | null {
	const lines = stripVTControlCharacters(log)
		.split("\n")
		.map((line) => line.trimEnd());
	const parts = new Map<string, string[]>();
	const failed: string[] = [];
	let part: string[] = [];
	for (const line of lines) {
		const name = PART.exec(line)?.[1];
		if (name) {
			part = [];
			parts.set(name, part);
		} else if (AGAIN.test(line)) {
			part.length = 0;
		} else if (ERROR.test(line) && PART_FAILED.test(line)) {
			failed.push(PART_FAILED.exec(line)?.[1] ?? "");
		} else {
			part.push(line);
		}
	}
	const files = failed.map((name) => filesOf(parts.get(name) ?? []));
	return files.length > 0 && files.every((list) => list !== null)
		? [...new Set(files.flat() as string[])]
		: null;
}

/** `<package> <file>` for each of them; two packages with such a file: both. */
export function inPackages(
	files: string[],
	tracked: string[],
	packages: string[]
): string[] | null {
	const all = new Set(tracked);
	const found = files.map((file) =>
		packages.filter((dir) => all.has(`${dir}/${file}`))
	);
	return found.some((dirs) => dirs.length === 0)
		? null
		: found.flatMap((dirs, i) => dirs.map((dir) => `${dir} ${files[i]}`));
}

/** `bun test` with the flags of the package's own script, or null: another kind of script. */
export function testCommand(script: string, files: string[]): string[] | null {
	const flags = FLAGS.exec(script)?.[1];
	return flags === undefined
		? null
		: ["bun", "test", ...flags.split(" ").filter(Boolean), ...files];
}

function find(log: string): number {
	const tracked = spawnSync("git", ["ls-files"], {
		encoding: "utf8",
		maxBuffer: 256_000_000,
	}).stdout.split("\n");
	const packages = tracked
		.filter((path) => path.endsWith("/package.json"))
		.map((path) => path.slice(0, -"/package.json".length));
	const files = failedFiles(readFileSync(log, "utf8"));
	const list = files && inPackages(files, tracked, packages);
	if (!list) {
		return 1;
	}
	console.log(list.join("\n"));
	return 0;
}

/** One package's files. Only docs tests failed: passed, as in test-group.sh. */
function passes(dir: string, files: string[]): boolean {
	const scripts = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
	const command =
		dir === SERVER
			? ["bun", "run", "test", ...files]
			: testCommand(scripts.scripts?.test ?? "", files);
	if (!command) {
		console.log(`${dir}: its tests are not run with bun test`);
		return false;
	}
	const [name = "bun", ...args] = command;
	const { status, stderr, stdout } = spawnSync(name, args, {
		cwd: dir,
		encoding: "utf8",
		maxBuffer: 256_000_000,
	});
	console.log(`== ${dir}: ${command.join(" ")}\n${stdout}${stderr}`);
	if (status === 1 && dir === SERVER) {
		const log = join(process.env.RUNNER_TEMP ?? "/tmp", "again.log");
		writeFileSync(log, stdout + stderr);
		const paperwork = join(import.meta.dir, "paperwork.ts");
		return spawnSync("bun", [paperwork, log]).status === 0;
	}
	return status === 0;
}

function run(list: string): number {
	const byPackage = new Map<string, string[]>();
	for (const line of readFileSync(list, "utf8").split("\n").filter(Boolean)) {
		const [dir = "", file = ""] = line.split(" ");
		// A file that another change, or a newer main, has added is not of this change.
		if (existsSync(join(dir, file))) {
			byPackage.set(dir, [...(byPackage.get(dir) ?? []), `./${file}`]);
		}
	}
	const results = [...byPackage].map(([dir, files]) => passes(dir, files));
	return results.every(Boolean) ? 0 : 1;
}

if (import.meta.main) {
	const [what, path = ""] = process.argv.slice(2);
	process.exit(what === "run" ? run(path) : find(path));
}
