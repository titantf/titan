#!/usr/bin/env bun
// Fast pre-push check (the Husky pre-push hook): the usual causes of a red
// main, on the commits being pushed, never on the working tree. Many agents
// share one folder, so its uncommitted files are other people's half-done
// work and must not fail your push.
//
//   - Biome on the pushed files as committed, in a copy of their own: the
//     folder may hold other versions of them. In the version the pushed commit
//     pins: when the folder's install is older, one of its own in tmp (#656).
//   - No file goes back to how it was before a recent commit on main, unless the
//     message says so (undo.ts).
//   - File length on the pushed files as committed (pure git).
//   - The lists made from the game plugins are up to date, when the push can
//     change them (generated.ts, #2132).
//   - A new API route or field comes with its line in the API list
//     (api-list.ts, #3495).
//   - These are not run again for changes that already passed
//     (passed.ts): a push that lost the race to another one retries fast.
//   - Type check of the touched packages, only with PRECHECK_TYPES=1 (off by
//     default: never on the shared PC; CI type checks every push).
//     tsc reads the disk, so while the folder has uncommitted TypeScript only
//     errors in pushed, unedited files block; the rest is printed as a note.
//
//   bun run check:push                    all but the type check
//   PRECHECK_TYPES=1 bun run check:push   plus the type check (CI machines)
//   HUSKY=0 git push                    skip the hook (red-main fixes only)
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import { text as readAll } from "node:stream/consumers";
import { spawn, spawnSync } from "bun";
import { API_LIST, apiListMessage, touchesApi } from "./api-list";
import { listsCheck, touchesLists } from "./generated";
import { changeKey, hasPassed, rememberPass } from "./passed";
import { parseChanges, undoMessage, undoneByPush } from "./undo";
import { workspacesWith } from "./workspaces";

const ROOT = join(import.meta.dir, "..", "..");
const LINTED = /\.(?:[cm]?[jt]sx?|jsonc?|css)$/;
const TYPED = /\.(?:[cm]?tsx?|json)$/;
const ZERO = /^0+$/;
const SPACES = /\s+/;
// "web:check-types: src/a.ts(3,5): error TS2322: ..." (turbo prefix, tsc line).
const TSC_ERROR = /^(\S+?):check-types: (.+?)\(\d+,\d+\): error TS\d+/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: strips terminal colours
const ANSI = /\u001b\[[0-9;]*m/g;
const BLOB = /^[0-9a-f]+ blob (\d+)$/;
const NEWLINE = 10;
const EXACT = /^\d+\.\d+\.\d+$/;
const LINT_TOOLS = ["@biomejs/biome", "ultracite"];
// Files per Biome call (the Windows command line holds about 32k characters).
const MAX_FILE_ARGS = 200;
const PASSED = join(ROOT, "tmp", "precheck-passed");
/** A change to one of these makes every earlier pass void. */
const RULES = [
	"biome.json",
	"scripts/ci/api-list.ts",
	"scripts/ci/generated.ts",
	"scripts/ci/precheck.ts",
	"scripts/file-lines/config.ts",
	"scripts/file-lines/rule.ts",
];

function git(args: string[]): string {
	const out = spawnSync(["git", ...args], { cwd: ROOT, stderr: "ignore" });
	return out.exitCode === 0 ? out.stdout.toString().trim() : "";
}

/** The same without waiting: starting git is the slow part on Windows. */
async function gitSoon(args: string[]): Promise<string> {
	const run = spawn(["git", ...args], { cwd: ROOT, stderr: "ignore" });
	const [out, code] = await Promise.all([readAll(run.stdout), run.exited]);
	return code === 0 ? out.trim() : "";
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

/**
 * The pushed range: from git's pre-push stdin ("<local ref> <local sha>
 * <remote ref> <remote sha>"), else origin/main..HEAD for a manual run. Git
 * leaves out a ref it will reject because the remote moved on: nothing to check.
 */
async function pushedRange(): Promise<{ from: string; to: string } | null> {
	const stdin = process.stdin.isTTY ? "" : await readAll(process.stdin);
	// Git still runs the hook when main moved ahead and it will refuse the
	// push, but lists no commits. HEAD is then someone else's work.
	if (process.env.PRECHECK_HOOK === "1" && stdin.trim() === "") {
		console.log("precheck: nothing to push (main moved: fetch and retry).");
		return null;
	}
	const fromHook = process.argv.length > 2; // the hook passes the remote's name
	if (fromHook && stdin.trim() === "") {
		console.log(
			"precheck: nothing to push. If git rejects it below, main moved: fetch, put your commit on the new origin/main and push again."
		);
		return null;
	}
	const refs = lines(stdin)
		.map((line) => line.trim().split(SPACES))
		.filter(([, local = ""]) => local !== "" && !ZERO.test(local));
	if (stdin.trim() !== "" && refs.length === 0) {
		return null; // only branch deletions
	}
	const [, to = "HEAD", , remote = ""] = refs[0] ?? [];
	const known =
		remote !== "" && !ZERO.test(remote) && git(["cat-file", "-t", remote]);
	const from =
		(known ? remote : git(["merge-base", to, "origin/main"])) || `${to}~1`;
	return { from, to };
}

async function step(label: string, cmd: string[], cwd = ROOT) {
	const started = performance.now();
	const run = spawn(cmd, { cwd, stderr: "inherit", stdout: "inherit" });
	return done(label, (await run.exited) === 0, started);
}

function done(label: string, ok: boolean, started: number): boolean {
	const seconds = ((performance.now() - started) / 1000).toFixed(1);
	console.log(`${ok ? "ok" : "FAILED"}: ${label} (${seconds} s)`);
	return ok;
}

/** Files of a commit, read with one git process; a missing one is left out. */
function filesAt(commit: string, paths: string[]): Map<string, Buffer> {
	const { stdout } = spawnSync(["git", "cat-file", "--batch"], {
		cwd: ROOT,
		stderr: "ignore",
		stdin: Buffer.from(paths.map((path) => `${commit}:${path}\n`).join("")),
	});
	const files = new Map<string, Buffer>();
	let at = 0;
	for (const path of paths) {
		const start = stdout.indexOf(NEWLINE, at) + 1;
		const size = BLOB.exec(stdout.subarray(at, start - 1).toString())?.[1];
		at = start;
		if (size !== undefined) {
			files.set(path, stdout.subarray(start, start + Number(size)));
			at += Number(size) + 1;
		}
	}
	return files;
}

/** Where a file's package.json can be: its folder and every one above. */
function manifestsOf(path: string): string[] {
	const dir = posix.dirname(path);
	return dir === "."
		? ["package.json"]
		: [`${dir}/package.json`, ...manifestsOf(dir)];
}

function installed(home: string, tool: string): string {
	const file = join(home, "node_modules", tool, "package.json");
	return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).version : "";
}

/**
 * The folder with the Biome and shared rules that a commit pins. Nobody runs
 * an install in the shared folder, and an older Biome rejects newer settings,
 * so another version gets a small install in tmp, made once.
 */
async function lintHome(commit: string): Promise<string> {
	const manifest = JSON.parse(git(["show", `${commit}:package.json`]) || "{}");
	const wanted = LINT_TOOLS.map((tool) => ({
		tool,
		version: String(manifest.devDependencies?.[tool] ?? ""),
	}));
	const has = (dir: string) =>
		wanted.every(({ tool, version }) => installed(dir, tool) === version);
	if (!wanted.every(({ version }) => EXACT.test(version)) || has(ROOT)) {
		return ROOT;
	}
	const name = `lint-${wanted.map(({ version }) => version).join("-")}`;
	const home = join(ROOT, "tmp", name);
	if (has(home)) {
		return home;
	}
	const fresh = `${home}.${process.pid}`;
	mkdirSync(fresh, { recursive: true });
	writeFileSync(join(fresh, "package.json"), '{ "private": true }\n');
	const specs = wanted.map(({ tool, version }) => `${tool}@${version}`);
	const add = [process.execPath, "add", "--exact", "--ignore-scripts"];
	await step(`Install ${specs.join(" ")}`, [...add, ...specs], fresh);
	try {
		renameSync(fresh, home);
	} catch {
		rmSync(fresh, { force: true, recursive: true }); // another push was first
	}
	return home;
}

/**
 * Biome on the pushed content. The copy is in tmp: git ignores it, Biome finds
 * its shared rules in the node_modules above, and reads no package.json in a
 * folder that starts with a dot.
 */
async function lintPushed(commit: string, paths: string[]) {
	const home = await lintHome(commit);
	const copy = join(home, "tmp", `precheck-${process.pid}`);
	const wanted = new Set([
		"biome.json",
		...paths,
		...paths.flatMap(manifestsOf),
	]);
	const biome = join(home, "node_modules", "@biomejs", "biome", "bin", "biome");
	const batches: Promise<boolean>[] = [];
	try {
		for (const [path, content] of filesAt(commit, [...wanted])) {
			mkdirSync(dirname(join(copy, path)), { recursive: true });
			writeFileSync(join(copy, path), content);
		}
		for (let at = 0; at < paths.length; at += MAX_FILE_ARGS) {
			const batch = paths.slice(at, at + MAX_FILE_ARGS);
			const cmd = [process.execPath, biome, "check"];
			cmd.push("--no-errors-on-unmatched", ...batch);
			batches.push(step(`Biome, ${batch.length} pushed files`, cmd, copy));
		}
		return await Promise.all(batches);
	} finally {
		rmSync(copy, { force: true, recursive: true });
	}
}

/** Repo-relative path of a tsc error path printed in a package folder. */
function repoPath(pkg: string, file: string, dirs: Map<string, string>) {
	const dir = dirs.get(pkg);
	return dir
		? posix.normalize(posix.join(dir, file.replaceAll("\\", "/")))
		: file;
}

async function undoCheck(span: { from: string; to: string }) {
	const started = performance.now();
	const undone = await undoneByPush(span.from, span.to);
	if (undone.length > 0) {
		console.error(undoMessage(undone));
	}
	return done("Undoes no recent work", undone.length === 0, started);
}

async function gameLists(span: { from: string; to: string }) {
	const started = performance.now();
	const ok = await listsCheck(span);
	return done("Lists made from the game plugins", ok, started);
}

function apiList({ from, to }: { from: string; to: string }, paths: string[]) {
	const started = performance.now();
	const before = filesAt(from, [...paths, API_LIST]);
	const after = filesAt(to, [...paths, API_LIST]);
	const message = apiListMessage(
		paths.map((path) => ({
			after: after.get(path)?.toString() ?? "",
			before: before.get(path)?.toString() ?? "",
			path,
		})),
		after.get(API_LIST)?.toString() ?? "",
		git(["log", "--format=%B", `${from}..${to}`]),
		before.get(API_LIST)?.toString()
	);
	if (message !== "") {
		console.error(message);
	}
	return done("API list", message === "", started);
}

function typeCheck(span: { from: string; to: string }, files: Set<string>) {
	const started = performance.now();
	const label = "Type check of the touched packages";
	const status = git(["status", "--porcelain", "--untracked-files=all"]);
	const dirty = new Set(
		lines(status).map((line) => line.slice(3).split(" -> ").pop()?.trim() ?? "")
	);
	const dirtyTyped = [...dirty].filter((path) => TYPED.test(path));
	const out = spawnSync(
		[
			"bunx",
			"turbo",
			"run",
			"check-types",
			`--filter=...[${span.from}...${span.to}]`,
			"--continue",
			"--output-logs=errors-only",
		],
		{ cwd: ROOT, stderr: "pipe", stdout: "pipe" }
	);
	if (out.exitCode === 0) {
		return done(label, true, started);
	}
	const text = `${out.stdout.toString()}\n${out.stderr.toString()}`.replace(
		ANSI,
		""
	);
	if (dirtyTyped.length === 0) {
		console.error(text); // the disk is the pushed commit: every error counts
		return done(label, false, started);
	}
	const dirs = new Map(
		workspacesWith("check-types").map(({ dir, name }) => [name, dir])
	);
	const blocking: string[] = [];
	const others: string[] = [];
	for (const line of lines(text)) {
		const match = TSC_ERROR.exec(line);
		if (!match) {
			continue;
		}
		const path = repoPath(match[1] ?? "", match[2] ?? "", dirs);
		(files.has(path) && !dirty.has(path) ? blocking : others).push(line);
	}
	if (others.length > 0) {
		console.log(
			`note: ${others.length} type errors outside your pushed files, with ${dirtyTyped.length} uncommitted TypeScript files in the folder (not blocking; CI checks the commit):`
		);
		console.log(others.slice(0, 10).join("\n"));
	}
	if (blocking.length > 0) {
		console.error(blocking.join("\n"));
		console.error(
			"These are in files you push. If someone's uncommitted change causes them, push with PRECHECK_TYPES=0."
		);
	}
	return done(label, blocking.length === 0, started);
}

const range = await pushedRange();
if (range === null) {
	process.exit(0);
}
// All at the same time: starting git is the slow part on Windows.
const undoes = undoCheck(range);
const [raw, rules] = await Promise.all([
	gitSoon([
		"diff",
		"--raw",
		"--no-abbrev",
		"--no-renames",
		range.from,
		range.to,
	]),
	gitSoon(["rev-parse", ...RULES.map((path) => `${range.to}:${path}`)]),
]);
const changed = parseChanges(raw)
	.filter(({ after }) => !ZERO.test(after))
	.map(({ path }) => path);
const pushed = new Set(changed);
const linted = changed.filter((path) => LINTED.test(path));
if (!(await undoes)) {
	process.exit(1); // built on an older tree: the other checks would be wasted
}
const key = raw !== "" && rules !== "" ? changeKey(raw, rules) : "";
const results: boolean[] = [];
if (key !== "" && hasPassed(PASSED, key)) {
	console.log("ok: everything here passed before for these same changes");
} else {
	// Also when a push only takes a file away.
	const touched = parseChanges(raw).map(({ path }) => path);
	const api = touched.filter(touchesApi);
	const [lint, length, lists, listed] = await Promise.all([
		linted.length > 0 ? lintPushed(range.to, linted) : [],
		step("File length", [
			"bun",
			"scripts/file-lines/cli.ts",
			"--range",
			range.from,
			range.to,
		]),
		touchesLists(touched) ? gameLists(range) : true,
		api.length > 0 ? apiList(range, api) : true,
	]);
	results.push(...lint, length, lists, listed);
	if (key !== "" && !results.includes(false)) {
		rememberPass(PASSED, key);
	}
}

// Opt-in only: with many agents pushing from one PC, a tsc per push stacked up
// to 18-50 GB of RAM. CI (ci.yml) type checks every push to main instead.
if (changed.length > 0 && process.env.PRECHECK_TYPES === "1") {
	results.push(typeCheck(range, pushed));
}

if (results.includes(false)) {
	console.error(
		"precheck failed: fix it before pushing (`bun run fix` fixes most Biome errors)."
	);
	process.exit(1);
}
