// What a trial checks (try.yml, #7103): the parts and test groups that the files of its
// change can break. Nearly every trial asked for everything, so a change of one plugin
// also ran the server tests, and finished changes waited an hour in the lines.
//
// "auto" among the parts adds those chosen here to the ones named beside it; without that
// word exactly the named parts run. "auto" as the groups: all, or group 0 alone without
// server code (noServer in trial-lines.ts). A list of groups is taken as it is.
//
// In doubt everything runs: a file that no rule below knows, a list that is missing. What
// is left out is not passed: the run says so, and main checks it after the push.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob, YAML } from "bun";
import { noServer, trialGroups } from "./trial-lines";

/** The parts with a job of their own. Lint is never left out: it is in the default of try.yml. */
const PARTS = ["types", "tests", "build", "plugins"];

/** Every test group: trialGroups() drops those that do not exist. */
const ALL_GROUPS = trialGroups(
	Array.from({ length: 20 }, (_, group) => group),
	false
);

const ALL = "types tests build plugins";
const LINT_ONLY = "";

/**
 * The parts a file can break, by the first rule that fits; no rule: all of them. Plugins
 * come on top for the files of `game` in .github/paths-filter.yml, as in suites.yml.
 * Lint also runs the repository's own checks and the tests of scripts/ci.
 */
const RULES: [RegExp, string][] = [
	// Settings, which reach further than their own folder.
	[
		/(?:^|\/)(?:package\.json|bunfig\.toml|turbo\.json|tsconfig[^/]*\.json|\.env[^/]*|\.npmrc)$/,
		ALL,
	],
	// The server and what it is made of: money, items, trades, sign-in, database.
	[/^apps\/server\/\S+\.test\.tsx?$/, "types tests"],
	[
		/^(?:apps\/server|packages\/(?:auth|contracts|db|game-contract|tf-equipped|tf-hud))\//,
		"types tests build",
	],
	[/^apps\/(?:trade-bot|discord-bot)\//, "types tests"],
	// The website and the apps for players.
	[/^apps\/(?:web|desktop|fumadocs)\/\S+\.test\.tsx?$/, "types tests"],
	[/^apps\/web\/e2e\//, "types tests"],
	[
		/^apps\/web\/public\/\S+\.(?:avif|gif|glb|jpe?g|mp3|mp4|ogg|png|svg|wav|webm|webp|woff2)$/,
		"tests build",
	],
	[/^apps\/fumadocs\/content\/\S+\.mdx?$/, "tests build"],
	[
		/^(?:apps\/(?:web|desktop|fumadocs)|packages\/(?:site|ui|tf-stage))\//,
		"types tests build",
	],
	[/^apps\/(?:native|extension)\//, "types tests"],
	// The game servers. The tests of the game read these docs and workflows too.
	[/^(?:game|scripts\/game|docs\/game)\//, "tests plugins"],
	[/^\.github\/workflows\/(?:plugin-release|saysounds)\.yml$/, "tests plugins"],
	// Texts and workflows: tests read them.
	[/^(?:docs|\.github)\//, "tests"],
	[/^[A-Z]+\.md$/, "tests"],
	// Scripts that only the lint job runs or reads.
	[/^scripts\/ci\/[\w-]+\.mjs$/, LINT_ONLY],
	[/^scripts\/(?:hygiene|file-lines|contributors)\//, LINT_ONLY],
];

const TEST_FILE = /^apps\/\S+\.test\.tsx?$/;
const DIFF_LINE = /^diff --git a\/(\S+) b\/(\S+)$/;
const SPACES = /\s+/;

/** The names of all files, old and new ones; null when the list is missing or cannot be read. */
export function filesOf(diffLines: string[]): string[] | null {
	const files: string[] = [];
	for (const line of diffLines) {
		const [, before, after] = DIFF_LINE.exec(line) ?? [];
		if (!(before && after)) {
			return null;
		}
		files.push(before, after);
	}
	return files.length > 0 ? [...new Set(files)] : null;
}

/** The parts of the first rule that fits; undefined for a file that no rule knows. */
const ruleOf = (file: string): string | undefined =>
	RULES.find(([path]) => path.test(file))?.[1];

/** The parts that one file can break. `game` is the list of paths-filter.yml, null without it. */
export function partsOf(file: string, game: string[] | null): string[] {
	const parts = (ruleOf(file) ?? ALL).split(" ").filter(Boolean);
	// The game's tests read code and pages of the apps, not their tests.
	const plugins =
		!(parts.includes("plugins") || TEST_FILE.test(file)) &&
		(game === null || game.some((path) => new Glob(path).match(file)));
	return plugins ? [...parts, "plugins"] : parts;
}

export interface Scope {
	groups: number[];
	/** Without server code: trial-lines.ts gets the list and runs the short group 0. */
	outside: boolean;
	parts: string[];
	/** The first file that asked for a part chosen here. */
	why: Record<string, string>;
}

export function trialScope(
	diffLines: string[],
	askedParts: string,
	askedGroups: string,
	game: string[] | null
): Scope {
	const named = askedParts.split(SPACES).filter(Boolean);
	const parts = new Set(named.filter((part) => part !== "auto"));
	const files = filesOf(diffLines);
	const why: Record<string, string> = {};
	if (named.includes("auto")) {
		if (files) {
			for (const file of files) {
				for (const part of partsOf(file, game)) {
					why[part] ??= file;
				}
			}
		} else {
			for (const part of PARTS) {
				why[part] = "no list of the files";
			}
		}
		// Groups named by hand are wanted, whatever the files are.
		if (askedGroups !== "auto" && askedGroups !== "[]") {
			why.tests ??= "groups named by hand";
		}
		for (const part of Object.keys(why)) {
			parts.add(part);
		}
	}
	// A file that could break anything can break the server too, wherever it is.
	const unknown = files?.some((file) => (ruleOf(file) ?? ALL) === ALL);
	const noServerCode = noServer(diffLines) && !unknown;
	if (askedGroups === "auto") {
		const groups = noServerCode ? [0] : ALL_GROUPS;
		return { groups, outside: noServerCode, parts: [...parts], why };
	}
	const groups = JSON.parse(askedGroups || "[]") as number[];
	// [0] repeats the group 0 that this change had; a longer list is run in full.
	const again = groups.length === 1 && groups[0] === 0;
	return { groups, outside: noServerCode && again, parts: [...parts], why };
}

/** The paths of `game` in paths-filter.yml, kept beside this file; null when unreadable. */
export function gamePaths(file: string): string[] | null {
	try {
		const { game } = YAML.parse(readFileSync(file, "utf8")) as {
			game?: string[];
		};
		return game?.length ? game : null;
	} catch {
		return null;
	}
}

if (import.meta.main) {
	const { CHANGED, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, TEST_GROUPS } =
		process.env;
	const diffLines =
		CHANGED && existsSync(CHANGED)
			? readFileSync(CHANGED, "utf8").split("\n").filter(Boolean)
			: [];
	const { groups, outside, parts, why } = trialScope(
		diffLines,
		process.env.PARTS ?? "",
		TEST_GROUPS ?? "",
		gamePaths(join(import.meta.dir, "paths-filter.yml"))
	);
	for (const [part, file] of Object.entries(why)) {
		console.log(`${part}: ${file}`);
	}
	const left = ["lint", ...PARTS].filter((part) => !parts.includes(part));
	const some = groups.length < ALL_GROUPS.length || outside;
	const tests = some ? ` (test groups ${JSON.stringify(groups)} only)` : "";
	const said = `This trial checks: ${parts.join(", ") || "nothing"}${parts.includes("tests") ? tests : ""}. Not checked: ${left.join(", ") || "nothing"}.`;
	console.log(`::notice title=Parts of this trial::${said}`);
	if (GITHUB_STEP_SUMMARY) {
		appendFileSync(GITHUB_STEP_SUMMARY, `${said}\n`);
	}
	if (GITHUB_OUTPUT) {
		appendFileSync(
			GITHUB_OUTPUT,
			`parts=${parts.join(" ")}\ngroups=${JSON.stringify(groups)}\nchanged=${outside ? CHANGED : ""}\n`
		);
	}
}
