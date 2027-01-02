// How long the checks of one day waited and how often main was red (#7103), as Markdown.
//
//   GH_TOKEN=$(gh auth token) bun scripts/ci/check-times.ts [<day, such as 2027-01-02>]
//
// Without a day: the last 24 hours. It writes nothing on GitHub. The day is in UTC.
// The runs come with their jobs, 100 runs a request (GraphQL), so a report needs about
// 15 requests, not one for each run. The last line says how many it took. What GitHub
// does not answer is named, and its row stays empty.
import { readdirSync, readFileSync } from "node:fs";

import { inLines } from "./server-lines";

const FOLDER = ".github/workflows";
const TRIALS = "try.yml";
const MAIN = "ci.yml";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Runs of one workflow in a request, and how many of the small ones share a request. */
const PAGE = 100;
const SMALL_PAGE = 20;
const TOGETHER = 15;
/** Jobs read of a run. Ours have fewer, also after a second try. */
const JOBS = 50;
/** The limit of an hour is shared with every bot: with fewer left it stops. */
const KEEP = 1000;

/** "Type check, side-4" or "Scramble on a server, line 1": a job that waited in a line. */
const LINE = /, (?:side-|line )(?:long-2|long|\d+)\)?$/;
/** They repeat that another job failed. CI OK alone: what may ship but has to be fixed (ci-ok.sh). */
const SUMMARIES = new Set(["CI OK", "Ship OK"]);
const ALONE = "only CI OK: bundle budget, docs or API lists, or a bot image";
const RED = new Set(["FAILURE", "STARTUP_FAILURE", "TIMED_OUT"]);
/** Jobs with one of these had no machine, or nobody can see whether they had one. */
const UNCLEAR = new Set(["CANCELLED", "SKIPPED"]);
const NAMED = 3;

export interface Job {
	completedAt: string | null;
	conclusion: string | null;
	name: string;
	/** For a job that still waits: when it began to wait. */
	startedAt: string | null;
	status: string;
}

export interface Run {
	checkSuite: {
		branch: { name: string } | null;
		checkRuns: { nodes: Job[]; totalCount: number };
		conclusion: string | null;
		status: string;
	};
	createdAt: string;
	event: string;
}

export interface Span {
	from: number;
	to: number;
}

const time = (text: string | null): number => Date.parse(text ?? "");

/** The whole UTC day, up to now when it is not over, or the last 24 hours. */
export function spanOf(day: string | undefined, now: number): Span {
	if (!day) {
		return { from: now - 24 * HOUR, to: now };
	}
	const from = DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
	// 30 February is read as 2 March.
	if (Number.isNaN(from) || !new Date(from).toISOString().startsWith(day)) {
		throw new Error(`not a day like 2027-01-02: ${day}`);
	}
	if (from >= now) {
		throw new Error(`${day} has not begun in UTC`);
	}
	return { from, to: Math.min(from + 24 * HOUR, now) };
}

/** The value that this share of the numbers does not pass; undefined without numbers. */
export function atShare(numbers: number[], share: number): number | undefined {
	const sorted = numbers.toSorted((a, b) => a - b);
	return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)];
}

/** Each job once, as it was the first time: a second try hours later is not a wait. */
function firstTries(run: Run): Job[] {
	const first = new Map<string, Job>();
	for (const job of run.checkSuite.checkRuns.nodes) {
		const other = first.get(job.name);
		if (!other || time(job.startedAt) < time(other.startedAt)) {
			first.set(job.name, job);
		}
	}
	return [...first.values()];
}

const hadMachine = ({ conclusion, status }: Job): boolean =>
	status === "IN_PROGRESS" ||
	(status === "COMPLETED" && !UNCLEAR.has(conclusion ?? ""));

const finished = ({ checkSuite }: Run): boolean =>
	checkSuite.status === "COMPLETED";

const cancelled = (run: Run): boolean =>
	finished(run) && run.checkSuite.conclusion === "CANCELLED";

export interface Times {
	/** Minutes to the first check, for a run that had one. */
	first?: number;
	/** Minutes to the start of its last check, for a run that ended and was not cancelled. */
	last?: number;
	/** Minutes to the end, for the same runs. */
	total?: number;
	/** Minutes that a run without a first check waited: until it was cancelled, or so far. */
	waited?: number;
}

/**
 * The times of a run from its start. GitHub does not say whether a cancelled job had a
 * machine: a run whose only checks were cancelled counts as one that never started.
 */
export function timesOf(run: Run, now: number): Times {
	const since = (at: number) => (at - time(run.createdAt)) / MINUTE;
	const jobs = firstTries(run).filter(({ name }) => LINE.test(name));
	const ran = jobs.filter(hadMachine);
	if (ran.length === 0) {
		if (!finished(run)) {
			return { waited: since(now) };
		}
		const ends = jobs
			.filter(({ conclusion }) => conclusion === "CANCELLED")
			.map(({ completedAt }) => time(completedAt));
		return ends.length > 0 ? { waited: since(Math.max(...ends)) } : {};
	}
	const starts = ran.map(({ startedAt }) => time(startedAt));
	const first = since(Math.min(...starts));
	if (!finished(run) || cancelled(run)) {
		return { first };
	}
	return {
		first,
		last: since(Math.max(...starts)),
		total: since(Math.max(...ran.map((job) => time(job.completedAt)))),
	};
}

const minutes = (value: number | undefined): string => {
	if (value === undefined) {
		return "none";
	}
	return value < 10 ? value.toFixed(1) : String(Math.round(value));
};

const row = (cells: (number | string)[]): string => `| ${cells.join(" | ")} |`;

const WAITS = [
	"Runs",
	"A check started",
	"Cancelled before a check started",
	"Still waiting for the first check",
	"Without such a check (only lint, not needed, replaced early)",
	"**Wait for the first check, median**",
	"Wait for the first check, 90%",
	"The same median with the runs that never started, at least",
	"Ended and not cancelled",
	"Wait for the last check, median of these",
	"Start to end, median of these",
	"Cancelled in all, by a newer run or by hand",
];

/** One column of the first table: a value for each of WAITS. */
export function waits(runs: Run[], now: number): (number | string)[] {
	const times = runs.map((run) => timesOf(run, now));
	const known = (key: keyof Times) =>
		times.map((t) => t[key]).filter((value) => value !== undefined);
	const first = known("first");
	const waited = known("waited");
	const total = known("total");
	const open = runs.filter(
		(run, i) => !finished(run) && times[i]?.waited !== undefined
	).length;
	return [
		runs.length,
		first.length,
		waited.length - open,
		open,
		runs.length - first.length - waited.length,
		`**${minutes(atShare(first, 0.5))}**`,
		minutes(atShare(first, 0.9)),
		minutes(atShare([...first, ...waited], 0.5)),
		total.length,
		minutes(atShare(known("last"), 0.5)),
		minutes(atShare(total, 0.5)),
		runs.filter(cancelled).length,
	];
}

/** Pushes to main: a pull request from a fork can have a branch `main` too. */
export const ofMain = ({ checkSuite, event }: Run): boolean =>
	event === "push" && checkSuite.branch?.name === "main";

/** In how many of these red runs each job failed, the most often first. */
export function failedJobs(runs: Run[]): [string, number][] {
	const count = new Map<string, number>();
	for (const { checkSuite } of runs) {
		const names = checkSuite.checkRuns.nodes
			.filter(({ conclusion }) => RED.has(conclusion ?? ""))
			.map(({ name }) => name);
		const causes = new Set(names.filter((name) => !SUMMARIES.has(name)));
		if (causes.size === 0) {
			causes.add(names.includes("CI OK") ? ALONE : "no failed job");
		}
		for (const name of causes) {
			count.set(name, (count.get(name) ?? 0) + 1);
		}
	}
	return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** The second table. A waiting run that a newer push replaced never had a job. */
export function mainRows(runs: Run[]): [string, number | string][] {
	const ended = runs.filter(finished);
	const passed = ended.filter((r) => r.checkSuite.conclusion === "SUCCESS");
	const red = ended.filter((r) => RED.has(r.checkSuite.conclusion ?? ""));
	const replaced = ended.filter(
		(r) => cancelled(r) && r.checkSuite.checkRuns.totalCount === 0
	);
	const results = passed.length + red.length;
	const jobs = failedJobs(red)
		.slice(0, NAMED)
		.map(([name, count]) => `${name.replaceAll("|", "/")} (${count})`);
	const share = Math.round((red.length / results) * 100);
	return [
		["Passed", passed.length],
		["Failed", red.length],
		["Replaced by a newer push", replaced.length],
		["Stopped while it ran", ended.length - results - replaced.length],
		["Not ended", runs.length - ended.length],
		[
			"**Failed, of those that passed or failed**",
			results > 0 ? `**${share}%**` : "none",
		],
		["Failed most often (runs)", jobs.join("; ") || "none"],
	];
}

const utc = (at: number): string =>
	new Date(at).toISOString().slice(0, 16).replace("T", " ");

/** What was read: the runs of each workflow file, without those that gave no answer. */
export type Read = Map<string, Run[]>;

/** The report. `servers`: the workflow files with tests on a real game server. */
export function report(span: Span, servers: string[], read: Read): string {
	const own = (file: string) =>
		(read.get(file) ?? []).filter(
			({ createdAt }) =>
				time(createdAt) >= span.from && time(createdAt) < span.to
		);
	const missing = [TRIALS, MAIN, ...servers].filter((file) => !read.has(file));
	const answered = servers.filter((file) => read.has(file));
	const column = (files: string[]) =>
		files.some((file) => read.has(file))
			? waits(files.flatMap(own), span.to)
			: WAITS.map(() => "not known");
	const trials = column([TRIALS]);
	const tests = column(answered);
	const pushes = own(MAIN).filter(ofMain);
	const cut = [TRIALS, MAIN, ...answered]
		.flatMap(own)
		.filter(
			({ checkSuite: { checkRuns } }) =>
				checkRuns.totalCount > checkRuns.nodes.length
		).length;
	const lines = [
		`**Checks from ${utc(span.from)} to ${utc(span.to)} UTC**`,
		"",
		row(["Times in minutes", `Trials (${TRIALS})`, "Tests on a game server"]),
		"| --- | --- | --- |",
		...WAITS.map((name, i) => row([name, trials[i] ?? "", tests[i] ?? ""])),
		"",
		row([
			`Pushes to main (${MAIN})`,
			read.has(MAIN) ? pushes.length : "not known",
		]),
		"| --- | --- |",
		...(read.has(MAIN) ? mainRows(pushes).map(row) : []),
		"",
		"A wait goes from the start of the run to its first check that has to wait in a line. Lint and the choice of the line wait in none and do not count.",
	];
	if (missing.length > 0) {
		lines.push(
			"",
			`**Missing**, no answer from GitHub: ${missing.join(", ")}.`
		);
	}
	if (cut > 0) {
		lines.push("", `**Missing**: jobs of ${cut} runs with more than ${JOBS}.`);
	}
	return lines.join("\n");
}

interface Page {
	nodes: Run[];
	pageInfo: { endCursor: string | null; hasNextPage: boolean };
}

interface Answer {
	data?: Record<string, unknown> & {
		rateLimit?: { cost: number; remaining: number };
	};
	errors?: { message: string }[];
}

/** Sends one GraphQL request. */
export type Ask = (query: string) => Promise<Answer>;

interface Place {
	after: string | null;
	file: string;
}

/** The runs of some workflows, newest first, each from its own place in the list. */
export function queryFor(
	repository: string,
	places: Place[],
	size: number
): string {
	const lists = places.map(({ after, file }, i) => {
		const url = `https://github.com/${repository}/actions/workflows/${file}`;
		const from = after ? `, after: ${JSON.stringify(after)}` : "";
		return `w${i}: resource(url: ${JSON.stringify(url)}) { ... on Workflow { runs(first: ${size}${from}, orderBy: { field: CREATED_AT, direction: DESC }) { ...page } } }`;
	});
	return `query { rateLimit { cost remaining } ${lists.join(" ")} }
fragment page on WorkflowRunConnection {
	pageInfo { endCursor hasNextPage }
	nodes { createdAt event checkSuite { branch { name } conclusion status
		checkRuns(first: ${JOBS}, filterBy: { checkType: ALL }) {
			totalCount nodes { completedAt conclusion name startedAt status }
		}
	} }
}`;
}

/**
 * Reads the runs since `from`. A workflow with a page that did not come is left out whole:
 * half of its runs would give wrong numbers.
 */
export async function readRuns(
	ask: Ask,
	repository: string,
	groups: { files: string[]; size: number }[],
	from: number
): Promise<{ points: number; read: Read; requests: number }> {
	const read: Read = new Map();
	let left = Number.POSITIVE_INFINITY;
	let points = 0;
	let requests = 0;
	for (const { files, size } of groups) {
		let places: Place[] = files.map((file) => ({ after: null, file }));
		while (places.length > 0) {
			if (left < KEEP) {
				throw new Error(`stopped: GitHub gives only ${left} more this hour`);
			}
			requests += 1;
			// One after the other: the answer says whether enough requests are left.
			const { data, errors } = await ask(queryFor(repository, places, size));
			for (const { message } of errors ?? []) {
				console.error(`GitHub: ${message}`);
			}
			points += data?.rateLimit?.cost ?? 0;
			const next: Place[] = [];
			places.forEach(({ file }, i) => {
				const list = data?.[`w${i}`] as { runs?: Page } | null | undefined;
				if (!list?.runs) {
					read.delete(file);
					return;
				}
				const { nodes, pageInfo } = list.runs;
				read.set(file, [...(read.get(file) ?? []), ...nodes]);
				if (
					pageInfo.hasNextPage &&
					time(nodes.at(-1)?.createdAt ?? null) >= from
				) {
					next.push({ after: pageInfo.endCursor, file });
				}
			});
			places = next;
			left = data?.rateLimit?.remaining ?? left;
		}
	}
	return { points, read, requests };
}

const askGitHub: Ask = async (query) => {
	try {
		const answer = await fetch("https://api.github.com/graphql", {
			body: JSON.stringify({ query }),
			headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
			method: "POST",
			signal: AbortSignal.timeout(30_000),
		});
		return answer.ok
			? ((await answer.json()) as Answer)
			: { errors: [{ message: `answered ${answer.status}` }] };
	} catch (error) {
		return { errors: [{ message: String(error) }] };
	}
};

if (import.meta.main) {
	if (!process.env.GH_TOKEN) {
		console.error("GH_TOKEN is missing: GH_TOKEN=$(gh auth token) bun ...");
		process.exit(2);
	}
	const span = spanOf(process.argv[2], Date.now());
	const servers = readdirSync(FOLDER).filter(
		(file) =>
			file.endsWith(".yml") &&
			inLines(readFileSync(`${FOLDER}/${file}`, "utf8"))
	);
	const groups = [TRIALS, MAIN].map((file) => ({ files: [file], size: PAGE }));
	for (let i = 0; i < servers.length; i += TOGETHER) {
		const files = servers.slice(i, i + TOGETHER);
		groups.push({ files, size: SMALL_PAGE });
	}
	const { points, read, requests } = await readRuns(
		askGitHub,
		process.env.GITHUB_REPOSITORY ?? "titantf/titan",
		groups,
		span.from
	);
	console.log(report(span, servers, read));
	console.log(
		`\n${requests} requests, ${points} of the 5,000 points that GitHub gives an hour.`
	);
	if (read.size < servers.length + 2) {
		process.exit(1);
	}
}
