// The line of each job of a trial run (try.yml, #966): a JSON object such as
// {"types-web":4,"tests-3":13} for `side-<n>`, the lines only trials use (list in
// ci.yml). Every job gets the line with the least work in it, counted from the
// jobs of the other trials: with fixed lines by odd and even run numbers one half
// waited two hours while the other half waited one. Job names end in their line
// ("Tests (3), side-13"), which is how a later run finds the work in each.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

/** Lines of trials alone. One more is one machine less for the pushes to main. */
export const LINES = [3, 4, 5, 6, 12, 13];

/** Usual minutes of a job, by the start of its name. */
const MINUTES: [string, number][] = [
	["Tests", 6],
	["Build", 5],
	["Type check and lint", 5],
	["Type check", 4],
	["Game plugins", 4],
	["Lint", 2],
];
const LINE = /, side-(\d+)$/;

/** Test groups of scripts/ci/test-group.sh: 0 to this one. */
const LAST_GROUP = 4;

// One file of a patch, with both its names in a folder that no server code comes from,
// or a server test itself. scripts/ci is not one: it runs the tests. A package.json is
// not such a file either: it can change what the server gets installed.
const OUTSIDE = `(?:${[
	"apps/(?:web|native|desktop|extension|fumadocs)/\\S+",
	"packages/(?:site|ui|tf-stage)/\\S+",
	"(?:game|docs|\\.github)/\\S+",
	"scripts/(?!ci/)\\S+",
	"apps/server/\\S+\\.test\\.tsx?",
].join("|")})`;
const OUTSIDE_FILE = new RegExp(`^diff --git a/${OUTSIDE} b/${OUTSIDE}$`);

/**
 * True when the change has no server code: only the server tests that read other
 * folders, and those in the change, can see it (NO_SERVER in test-group.sh). A change of
 * server code gets all groups: nearly every one reaches 7 to 9 of 10 server tests (#2980).
 */
export function noServer(diffLines: string[]): boolean {
	return (
		diffLines.length > 0 &&
		diffLines.every(
			(line) => OUTSIDE_FILE.test(line) && !line.endsWith("/package.json")
		)
	);
}

/** The test groups that run: those asked for that exist, group 0 alone without server code. */
export function trialGroups(groups: number[], outside: boolean): number[] {
	const real = groups.filter((group) => group >= 0 && group <= LAST_GROUP);
	return outside && real.includes(0) ? [0] : real;
}

export interface TrialJob {
	name: string;
	status: string;
}

const minutesOf = (name: string): number =>
	MINUTES.find(([start]) => name.startsWith(start))?.[1] ?? 0;

/** Minutes of work in each line: all of a waiting job, half of a running one. */
export function workInLines(jobs: TrialJob[]): Map<number, number> {
	const work = new Map(LINES.map((line) => [line, 0]));
	for (const { name, status } of jobs) {
		const line = Number(LINE.exec(name)?.[1]);
		const before = work.get(line);
		if (before !== undefined && status !== "completed") {
			const share = status === "in_progress" ? 0.5 : 1;
			work.set(line, before + minutesOf(name) * share);
		}
	}
	return work;
}

/** The jobs of a run: the key in try.yml and the start of the job's name. */
export function trialJobs(parts: string, groups: number[]): [string, string][] {
	const jobs: [string, string][] = [];
	if (parts.includes("tests")) {
		jobs.push(
			...groups.map((group): [string, string] => [`tests-${group}`, "Tests"])
		);
	}
	if (parts.includes("build")) {
		jobs.push(["build", "Build"]);
	}
	const types = parts.includes("types");
	if (types || parts.includes("lint")) {
		const both = types && parts.includes("lint");
		const alone = types ? "Type check" : "Lint";
		jobs.push(["checks", both ? "Type check and lint" : alone]);
	}
	if (parts.includes("plugins")) {
		jobs.push(["plugins", "Game plugins"]);
	}
	return jobs;
}

/**
 * Longest jobs first, each into the line with the least work. `turn` (the run
 * number) picks the first of equal lines, so that runs sent together, which do
 * not see each other yet, do not all start in the same one.
 */
export function chooseLines(
	jobs: [string, string][],
	work: Map<number, number>,
	turn: number
): Record<string, number> {
	const left = new Map(work);
	const order = LINES.map(
		(_, i) => LINES[(i + turn) % LINES.length] ?? LINES[0]
	) as number[];
	const chosen: Record<string, number> = {};
	for (const [key, name] of jobs) {
		let best = order[0] as number;
		for (const line of order) {
			if ((left.get(line) ?? 0) < (left.get(best) ?? 0)) {
				best = line;
			}
		}
		left.set(best, (left.get(best) ?? 0) + minutesOf(name));
		chosen[key] = best;
	}
	return chosen;
}

async function api<T>(path: string): Promise<T> {
	const { GH_TOKEN, GITHUB_REPOSITORY } = process.env;
	const answer = await fetch(
		`https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/${path}`,
		{
			headers: {
				Accept: "application/vnd.github+json",
				Authorization: `Bearer ${GH_TOKEN}`,
			},
			signal: AbortSignal.timeout(20_000),
		}
	);
	if (!answer.ok) {
		throw new Error(`GitHub answered ${answer.status} to ${path}`);
	}
	return (await answer.json()) as T;
}

/** The jobs of the other trials that have not ended. */
async function openJobs(own: string): Promise<TrialJob[]> {
	const { workflow_runs } = await api<{
		workflow_runs: { id: number; status: string }[];
	}>("workflows/try.yml/runs?per_page=100");
	const open = workflow_runs.filter(
		({ id, status }) => status !== "completed" && String(id) !== own
	);
	const lists = await Promise.all(
		open.map(({ id }) =>
			api<{ jobs: TrialJob[] }>(`runs/${id}/jobs?per_page=100`)
		)
	);
	return lists.flatMap(({ jobs }) => jobs);
}

if (import.meta.main) {
	const {
		CHANGED,
		GITHUB_OUTPUT,
		GITHUB_RUN_ID,
		GITHUB_RUN_NUMBER,
		PARTS,
		TEST_GROUPS,
	} = process.env;
	let jobs: TrialJob[] = [];
	try {
		jobs = await openJobs(GITHUB_RUN_ID ?? "");
	} catch (error) {
		console.error(`::warning::lines chosen without the other trials: ${error}`);
	}
	const work = workInLines(jobs);
	const changed =
		CHANGED && existsSync(CHANGED)
			? readFileSync(CHANGED, "utf8").split("\n").filter(Boolean)
			: [];
	const asked = JSON.parse(TEST_GROUPS || "[]") as number[];
	const outside = noServer(changed) && asked.includes(0);
	const groups = trialGroups(asked, outside);
	console.log("test groups:", groups, outside ? "(no server code)" : "");
	console.log("minutes of work in each line:", Object.fromEntries(work));
	const lines = JSON.stringify(
		chooseLines(
			trialJobs(PARTS ?? "", groups),
			work,
			Number(GITHUB_RUN_NUMBER ?? 0)
		)
	);
	console.log(lines);
	if (GITHUB_OUTPUT) {
		appendFileSync(
			GITHUB_OUTPUT,
			`lines=${lines}\ngroups=${JSON.stringify(groups)}\nno_server=${outside ? 1 : ""}\n`
		);
	}
}
