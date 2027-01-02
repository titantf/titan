// The line of each job of a trial run (try.yml, #966): a JSON object such as
// {"types-web":4,"tests-3":12} for `side-<n>`, the lines only trials use (list in
// ci.yml). Every job gets the line with the least work in it, counted from the
// jobs of the other trials: with fixed lines by odd and even run numbers one half
// waited two hours while the other half waited one. Job names end in their line
// ("Tests (3), side-12"), which is how a later run finds the work in each.
// Between two pushes most machines stood idle while a hundred trial jobs waited in
// their lines (#2980), so a job that would wait takes an extra line while enough
// machines are free beside what a push to main needs.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

/** Lines of trials alone. One more is one machine less for the pushes to main. */
export const LINES = [3, 4, 5, 6, 12];

/** The line of game trials alone: no server test, build or website check stands in it (#7103). */
export const GAME = 7;

/** All that a game trial may ask for: the plugins, and what a change of plugins needs beside them. */
const GAME_JOBS = new Set(["plugins", "tests-0", "types"]);

/** Extra lines of trials, one job at a time, only while more than KEEP machines are free. */
export const EXTRA = [13, 14, 15, 16, 17, 18, 19];

/**
 * Jobs GitHub runs at once for us, and how many of them stay free for a push. It asks for
 * 10 at the same moment: types, tests, build and images. Two more, because trials that
 * choose in the same seconds do not see each other and other workflows start in between:
 * with exactly 10 a push waited five minutes for its last two test groups (#991).
 */
const MACHINES = 20;
export const PUSH = 12;
export const KEEP = PUSH;

/** With fewer requests left this hour, the extra lines stay closed: the next runs need them. */
const REQUESTS = 300;

/** Usual minutes of a job, by the start of its name. */
const MINUTES: [string, number][] = [
	["Tests", 6],
	["Build", 5],
	["Type check", 4],
	["Game plugins", 4],
];
const LINE = /, side-(\d+)$/;

/** Test groups of scripts/ci/test-group.sh: 0 to this one. */
const LAST_GROUP = 4;

// One file of a patch, with both its names in a folder that no server code comes from,
// or a server test itself. scripts/ci is not one: it runs the tests, but for its .mjs
// files, which take pictures and times. A package.json is not such a file either: it can
// change what the server gets installed.
const OUTSIDE = `(?:${[
	"apps/(?:web|native|desktop|extension|fumadocs)/\\S+",
	"packages/(?:site|ui|tf-stage)/\\S+",
	"(?:game|docs|\\.github)/\\S+",
	"scripts/(?!ci/)\\S+",
	"scripts/ci/[\\w-]+\\.mjs",
	"[A-Z]+\\.md",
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
	conclusion?: string | null;
	name: string;
	status: string;
}

const minutesOf = (name: string): number =>
	MINUTES.find(([start]) => name.startsWith(start))?.[1] ?? 0;

/** Minutes of work in each line: all of a waiting job, half of a running one. */
export function workInLines(jobs: TrialJob[]): Map<number, number> {
	const work = new Map([...LINES, GAME, ...EXTRA].map((line) => [line, 0]));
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

/** The jobs of a run that wait in a line: the key in try.yml and the start of the name. */
export function trialJobs(parts: string, groups: number[]): [string, string][] {
	const jobs: [string, string][] = [];
	if (parts.includes("types")) {
		jobs.push(["types", "Type check"]);
	}
	if (parts.includes("tests")) {
		jobs.push(
			...groups.map((group): [string, string] => [`tests-${group}`, "Tests"])
		);
	}
	if (parts.includes("build")) {
		jobs.push(["build", "Build"]);
	}
	if (parts.includes("plugins")) {
		jobs.push(["plugins", "Game plugins"]);
	}
	return jobs;
}

/** True for a trial of the plugins without other test groups and without a build. */
export const isGameTrial = (jobs: [string, string][]): boolean =>
	jobs.some(([key]) => key === "plugins") &&
	jobs.every(([key]) => GAME_JOBS.has(key));

/**
 * Longest jobs first, each into the line with the least work. A game trial may also
 * take the line GAME, and does so when no other is shorter. `turn` (the run
 * number) picks the first of equal lines, so that runs sent together, which do
 * not see each other yet, do not all start in the same one. A job that would wait
 * takes an empty extra line while more than KEEP of the `free` machines are left.
 */
export function chooseLines(
	jobs: [string, string][],
	work: Map<number, number>,
	turn: number,
	free = 0
): Record<string, number> {
	const left = new Map(work);
	const turned = (lines: number[]) =>
		lines.map((_, i) => lines[(i + turn) % lines.length] as number);
	const order = isGameTrial(jobs) ? [GAME, ...turned(LINES)] : turned(LINES);
	const extra = turned(EXTRA);
	const chosen: Record<string, number> = {};
	let spare = free - KEEP;
	for (const [key, name] of jobs) {
		let best = order[0] as number;
		for (const line of order) {
			if ((left.get(line) ?? 0) < (left.get(best) ?? 0)) {
				best = line;
			}
		}
		if (left.get(best) && spare > 0) {
			best = extra.find((line) => !left.get(line)) ?? best;
		}
		if (!left.get(best)) {
			spare -= 1;
		}
		left.set(best, (left.get(best) ?? 0) + minutesOf(name));
		chosen[key] = best;
	}
	return chosen;
}

let requestsLeft = Number.POSITIVE_INFINITY;

export async function api<T>(path: string): Promise<T> {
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
	requestsLeft = Math.min(
		requestsLeft,
		Number(answer.headers.get("x-ratelimit-remaining") ?? requestsLeft)
	);
	return (await answer.json()) as T;
}

/** Jobs that have a machine or are next to get one; `pending` ones wait for their line. */
export const onMachines = (jobs: TrialJob[]): number =>
	jobs.filter(({ status }) => status === "in_progress" || status === "queued")
		.length;

/**
 * Free machines for chooseLines(), from the jobs of all runs but main's, and those of
 * main's run: null when none runs or waits. One that runs or waits keeps PUSH machines,
 * also those it does not have yet. Between two runs of main all machines looked free:
 * trials took them, and the next push, seconds later, waited minutes for its jobs (#991).
 */
export function freeBeside(
	others: TrialJob[],
	main: TrialJob[] | null
): number {
	const free = MACHINES - onMachines(others);
	return main ? free - Math.max(PUSH, onMachines(main)) + KEEP : free;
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

/** Machines for more trials: the jobs of the trials are known, the other runs are asked. */
async function freeMachines(trials: TrialJob[]): Promise<number> {
	if (requestsLeft < REQUESTS) {
		console.log(`extra lines closed: ${requestsLeft} requests left this hour`);
		return 0;
	}
	const [running, pushes] = await Promise.all([
		api<{ workflow_runs: { id: number; path: string }[] }>(
			"runs?status=in_progress&per_page=100"
		),
		api<{ workflow_runs: { id: number; status: string }[] }>(
			"workflows/ci.yml/runs?branch=main&event=push&per_page=5"
		),
	]);
	const main = pushes.workflow_runs.filter(
		({ status }) => status !== "completed"
	);
	const mainIds = new Set(main.map(({ id }) => id));
	const others = running.workflow_runs.filter(
		({ id, path }) =>
			!(mainIds.has(id) || path.startsWith(".github/workflows/try.yml"))
	);
	const jobsOf = async (runs: { id: number }[]) => {
		const lists = await Promise.all(
			runs.map(({ id }) =>
				api<{ jobs: TrialJob[] }>(`runs/${id}/jobs?per_page=100`)
			)
		);
		return lists.flatMap(({ jobs }) => jobs);
	};
	const [otherJobs, mainJobs] = await Promise.all([
		jobsOf(others),
		jobsOf(main),
	]);
	return freeBeside(
		[...trials, ...otherJobs],
		main.length > 0 ? mainJobs : null
	);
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
	let free = 0;
	try {
		jobs = await openJobs(GITHUB_RUN_ID ?? "");
		free = await freeMachines(jobs);
	} catch (error) {
		console.error(
			`::warning::lines chosen without all the other jobs: ${error}`
		);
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
	console.log(
		`free machines: ${free}, requests left this hour: ${requestsLeft}`
	);
	const lines = JSON.stringify(
		chooseLines(
			trialJobs(PARTS ?? "", groups),
			work,
			Number(GITHUB_RUN_NUMBER ?? 0),
			free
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
