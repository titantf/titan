// Which tests on a real TF2 server a change needs, and when (#7103). They take half an
// hour and more in line, so they run after the push. Only money, trades, saved player data
// and code that can crash a server wait for theirs before it.
//
//   bun scripts/ci/server-tests.ts [<changed file>...]
//     For developers: what to test before the push, and what starts by itself after it.
//     Without files: what differs here from main.
//
//   bun scripts/ci/server-tests.ts choose
//     For plugin-tests.yml after a push: `plugins=<names>`, the tests whose sources changed
//     since the newest run that passed. So a failed, cancelled or replaced run is not
//     forgotten: the next one tests its files too. Needs GH_TOKEN with `actions: read`.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { sleep, spawnSync, YAML } from "bun";

import { inLines } from "./server-lines";
import { api } from "./trial-lines";

const WORKFLOWS = ".github/workflows";
const PLUGIN_TESTS = "plugin-tests.yml";
const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const GAMEDATA = "game/tf/addons/sourcemod/gamedata/";
/** What all plugin tests run with: one test shows that it works. */
const TOOLS = [
	`${SCRIPTING}/tests/harness.sp`,
	"game/tests/plugin-tests.sh",
	`${WORKFLOWS}/${PLUGIN_TESTS}`,
];
const TOOL_TEST = "titan-robotweapons";

/** Money, trades, items and what is saved of a player. */
const SAVED =
	/^game\/tf\/addons\/sourcemod\/scripting\/(?:titan-(?:api|battlepass|bounty|casino|contracts|economy|farm|hire|items|merchants|partner|store|supply)(?:\.sp$|\/)|titan-missions\/sidequest|include\/titan\/(?:events\/|(?:api|casino|chests|economy|hire|items|nopay|store|supply)\.inc$))/;
/** Reads, writes or calls the game's own memory: a mistake stops the server. */
const MEMORY =
	/DHook|DynamicDetour|DynamicHook|SDKCall|StoreToAddress|LoadFromAddress/;
const SOURCE = /\.(?:sp|inc)$/;
const ONLY_TESTS = /\/scripting\/tests\//;

const TEST_FILE = /^test-([a-z0-9-]+)\.sp$/;
const INCLUDE = /^[ \t]*#(?:try)?include[ \t]*(["<])([^">]+)[">]/gm;
const EXTENSION = /\.\w+$/;
const SPECIAL = /[.+?^${}()|[\]\\]/g;
const TRIES = 3;
const RETRY_MS = 2000;

/** The text of a file, undefined when there is none. */
export type Read = (path: string) => string | undefined;

/** Files of this checkout, each read once. */
export function reader(): Read {
	const texts = new Map<string, string | undefined>();
	return (path) => {
		if (!texts.has(path)) {
			let text: string | undefined;
			try {
				text = readFileSync(path, "utf8");
			} catch {
				// Not here, or a folder: SourceMod's own includes are not in the repository.
			}
			texts.set(path, text);
		}
		return texts.get(path);
	};
}

/** The names that plugin-tests.sh takes. */
export const pluginTestNames = (): string[] =>
	readdirSync(`${SCRIPTING}/tests`)
		.flatMap((file) => TEST_FILE.exec(file)?.[1] ?? [])
		.sort();

const sourceOf = (test: string): string => `${SCRIPTING}/tests/test-${test}.sp`;

/** A file and all that it includes, as the compiler finds them (-i in plugin-tests.sh). */
export function sourcesOf(start: string, read: Read): Set<string> {
	const found = new Set([start]);
	// The loop also goes over what it adds.
	for (const file of found) {
		for (const [, mark, name = ""] of (read(file) ?? "").matchAll(INCLUDE)) {
			const folders = [SCRIPTING, `${SCRIPTING}/include`];
			if (mark === '"') {
				folders.unshift(posix.dirname(file));
			}
			const names = EXTENSION.test(name)
				? [name]
				: [`${name}.inc`, `${name}.sp`, name];
			const path = names
				.flatMap((n) => folders.map((folder) => posix.join(folder, n)))
				.find((candidate) => read(candidate) !== undefined);
			if (path) {
				found.add(path);
			}
		}
	}
	return found;
}

/** The plugin tests that compile a changed file or read its gamedata. */
export function pluginTests(
	changed: string[],
	names: string[],
	read: Read
): string[] {
	const tool = changed.some((file) => TOOLS.includes(file));
	const files = new Set(changed.filter((file) => !TOOLS.includes(file)));
	const data = changed
		.filter((file) => file.startsWith(GAMEDATA))
		.map((file) => `"${posix.basename(file, ".txt")}"`);
	return names.filter(
		(name) =>
			(tool && name === TOOL_TEST) ||
			[...sourcesOf(sourceOf(name), read)].some(
				(file) =>
					files.has(file) || data.some((quoted) => read(file)?.includes(quoted))
			)
	);
}

/** Why a file needs its test before the push; undefined when the test can come after it. */
export function whyFirst(file: string, text = ""): string | undefined {
	if (!file.startsWith("game/") || ONLY_TESTS.test(file)) {
		return;
	}
	if (SAVED.test(file)) {
		return "money or saved player data";
	}
	if (file.startsWith(GAMEDATA) || (SOURCE.test(file) && MEMORY.test(text))) {
		return "can crash a server";
	}
}

/** The paths on which a push to main starts a workflow. */
export const pushPaths = (workflow: string): string[] =>
	(
		YAML.parse(workflow) as {
			on?: { push?: { paths?: string[] } | null } | null;
		} | null
	)?.on?.push?.paths ?? [];

/** GitHub's path filter: ** takes every character, * all but a slash. */
export function matches(pattern: string, path: string): boolean {
	const source = pattern
		.split("**")
		.map((part) =>
			part
				.split("*")
				.map((text) => text.replace(SPECIAL, "\\$&"))
				.join("[^/]*")
		)
		.join(".*");
	return new RegExp(`^${source}$`).test(path);
}

/** It can test a change that is not pushed yet. */
export const takesPatch = (workflow: string): boolean =>
	workflow.includes("apply-patch.sh");

export interface Plan {
	/** Start by themselves after the push. */
	after: { files: string[]; tests: string[] };
	/** Have to pass before the push. */
	before: { files: string[]; tests: string[] };
	/** Files that should be tested before the push, but no server test can. */
	untested: string[];
	/** The files that are the reason for `before`. */
	why: Map<string, string>;
}

/** What one change needs. `workflows`: text by file name. */
export function plan(
	changed: string[],
	workflows: Map<string, string>,
	names: string[],
	read: Read
): Plan {
	const onServer = [...workflows]
		.filter(([file, text]) => file !== PLUGIN_TESTS && inLines(text))
		.map(([file, text]) => ({
			file,
			patch: takesPatch(text),
			paths: pushPaths(text),
		}));
	const startedBy = (files: string[]) =>
		onServer.filter(({ paths }) =>
			paths.some((pattern) => files.some((file) => matches(pattern, file)))
		);
	const why = new Map<string, string>();
	const untested: string[] = [];
	for (const file of changed) {
		const reason = whyFirst(file, read(file));
		if (!reason) {
			continue;
		}
		why.set(file, reason);
		if (
			pluginTests([file], names, read).length === 0 &&
			!startedBy([file]).some(({ patch }) => patch)
		) {
			untested.push(file);
		}
	}
	const first = [...why.keys()];
	return {
		after: {
			files: startedBy(changed).map(({ file }) => file),
			tests: pluginTests(changed, names, read),
		},
		before: {
			files: startedBy(first)
				.filter(({ patch }) => patch)
				.map(({ file }) => file),
			tests: pluginTests(first, names, read),
		},
		untested,
		why,
	};
}

/** The plan in words. */
export function advice({ after, before, untested, why }: Plan): string[] {
	const patch = "-f patch=<base commit>:<blob>";
	const first = [
		...(before.tests.length > 0
			? [
					`  gh workflow run ${PLUGIN_TESTS} -f plugins="${before.tests.join(" ")}" ${patch}`,
				]
			: []),
		...before.files.map((file) => `  gh workflow run ${file} ${patch}`),
	];
	const later = [
		...(after.tests.length > 0
			? [`  ${PLUGIN_TESTS}: ${after.tests.join(" ")}`]
			: []),
		...after.files.map((file) => `  ${file}`),
	];
	return [
		...(first.length > 0
			? [
					"These have to pass before the push (scripts/ci/apply-patch.sh explains the patch):",
					...first,
					"because of",
					...[...why]
						.filter(([file]) => !untested.includes(file))
						.map(([file, reason]) => `  ${file}: ${reason}`),
				]
			: ["No server test to wait for before the push."]),
		...(untested.length > 0
			? [
					"No server test can try these before the push, so read them twice:",
					...untested.map((file) => `  ${file}: ${why.get(file)}`),
				]
			: []),
		...(later.length > 0
			? ["These start by themselves after the push:", ...later]
			: ["No server test starts after the push."]),
	];
}

function git(...args: string[]): string {
	const { exitCode, stderr, stdout } = spawnSync(["git", ...args]);
	if (exitCode !== 0) {
		throw new Error(`git ${args[0]}: ${stderr.toString()}`);
	}
	return stdout.toString();
}

const filesOf = (...args: string[]): string[] =>
	git("diff", "--name-only", "--no-renames", ...args)
		.split("\n")
		.filter(Boolean);

/** The commit of the newest push whose plugin tests passed. */
async function lastPassed(): Promise<string | undefined> {
	const path = `workflows/${PLUGIN_TESTS}/runs?event=push&branch=main&status=success&per_page=1`;
	for (let left = TRIES - 1; ; left -= 1) {
		try {
			const { workflow_runs } = await api<{
				workflow_runs: { head_sha: string }[];
			}>(path);
			return workflow_runs[0]?.head_sha;
		} catch (error) {
			// Red, not a guess: a guess could leave a test out.
			if (left <= 0) {
				throw error;
			}
			await sleep(RETRY_MS);
		}
	}
}

async function choose(): Promise<void> {
	const base = (await lastPassed()) || process.env.BEFORE;
	if (!base) {
		throw new Error("no commit to compare with");
	}
	git("fetch", "-q", "--depth=1", "--filter=blob:none", "origin", base);
	const changed = filesOf(base, "HEAD");
	const tests = pluginTests(changed, pluginTestNames(), reader());
	console.log(`${changed.length} files changed since ${base}`);
	const output = `plugins=${tests.join(" ")}`;
	console.log(output);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `${output}\n`);
	}
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args[0] === "choose") {
		await choose();
	} else {
		const changed =
			args.length > 0 ? args : filesOf("--merge-base", "origin/main");
		const workflows = new Map(
			readdirSync(WORKFLOWS)
				.filter((file) => file.endsWith(".yml"))
				.map((file) => [file, readFileSync(`${WORKFLOWS}/${file}`, "utf8")])
		);
		const lines = advice(plan(changed, workflows, pluginTestNames(), reader()));
		console.log(lines.join("\n"));
	}
}
