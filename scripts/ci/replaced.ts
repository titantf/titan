#!/usr/bin/env bun
// On main a started run finishes and only the newest waiting push runs next
// (#991), so a run must also look after the pushes whose runs it replaced. This
// finds them, from GitHub's list of runs.
//
//   bun scripts/ci/replaced.ts suites                  (suites.yml)
//     `game=<sha>` and `desktop=<sha>`: the newest commit on main where that
//     suite ran and passed. suites.yml runs a suite when a file of it differs
//     from there. Empty (none found, or GitHub did not answer): run the suite.
//
//   bun scripts/ci/replaced.ts undo <before> <commit>  (undo-check.yml)
//     Runs undo.ts on every push since the last run that looked at them all,
//     one push at a time: together, a push that undoes another one hides both.
//
//   bun scripts/ci/replaced.ts tested <workflow file> <step>  (tests on a game server)
//     `tested=true`: this push needs no test of its own. These runs wait hours in line and
//     then test the newest main, so a push that came before such a run started was in it.
//     True only when that run's <step> passed. GitHub did not answer: the test runs (#2980).
//
// Needs GITHUB_TOKEN with `actions: read`. Tested by
// scripts/hygiene/replaced-runs.test.ts.
import { appendFileSync } from "node:fs";
import { sleep, spawnSync } from "bun";

import { undoMessage, undoneByPush } from "./undo";

/** The step of undo-check.yml that runs once every waiting push was compared. */
export const LOOKED_STEP = "Every waiting push was looked at";
/** The step of a game server test that asks `tested`; runs without it tested their own push. */
export const TESTED_STEP = "Was this change tested already";
const SUITES = { desktop: "Desktop", game: "Game" } as const;
/** Finished runs whose jobs are read before a suite simply runs. */
const MAX_LOOKUPS = 40;
/** Green runs of a game server test whose jobs are read before it simply runs. */
const MAX_TESTED_LOOKUPS = 5;
const TRIES = 3;
const RETRY_MS = 2000;
const OWN_EVENTS = new Set(["push", "workflow_dispatch"]);

export interface Run {
	conclusion: string | null;
	created_at?: string;
	event: string;
	head_branch: string | null;
	head_sha: string;
	id: number;
	run_attempt: number;
	status: string;
}

export interface Job {
	conclusion: string | null;
	name: string;
	started_at?: string | null;
	steps?: { conclusion: string | null; name: string }[];
}

type Passed = Record<keyof typeof SUITES, string>;
type JobsOf = (run: Run) => Promise<Job[]>;

/** Runs of main itself: a pull request from a fork can have a branch `main` too. */
const ofMain = (run: Run): boolean =>
	run.head_branch === "main" && OWN_EVENTS.has(run.event);

/** The suite ran and every job of it passed. A skipped suite is one job without a "/". */
export function suitePassed(jobs: Job[], suite: string): boolean {
	const own = jobs.filter(({ name }) => name.startsWith(`${suite} / `));
	return own.length > 0 && own.every((job) => job.conclusion === "success");
}

/** The newest commit where each suite passed; empty when none is found. */
export async function lastPassed(runs: Run[], jobsOf: JobsOf): Promise<Passed> {
	const found: Passed = { desktop: "", game: "" };
	const finished = runs
		.filter(
			(run) =>
				ofMain(run) &&
				(run.conclusion === "success" ||
					// A second try lists only a part of the jobs of a red run.
					(run.conclusion === "failure" && run.run_attempt === 1))
		)
		.slice(0, MAX_LOOKUPS);
	for (const run of finished) {
		if (found.desktop && found.game) {
			break;
		}
		const jobs = await jobsOf(run);
		for (const key of ["desktop", "game"] as const) {
			if (!found[key] && suitePassed(jobs, SUITES[key])) {
				found[key] = run.head_sha;
			}
		}
	}
	return found;
}

/** The run that tested main after the push of run `own`, so with its change; undefined when none did. */
export async function testedBy(
	{ own, runs, step }: { own: number; runs: Run[]; step: string },
	jobsOf: JobsOf
): Promise<Run | undefined> {
	const pushed = runs.find(({ id }) => id === own)?.created_at;
	if (!pushed) {
		return;
	}
	const green = runs.filter(
		(run) =>
			run.id !== own &&
			run.event === "push" &&
			run.head_branch === "main" &&
			run.conclusion === "success"
	);
	for (const run of green.slice(0, MAX_TESTED_LOOKUPS)) {
		const hasChange = (await jobsOf(run)).some(({ started_at, steps }) => {
			const passed = (name: string) =>
				steps?.some((s) => s.name === name && s.conclusion === "success");
			return (
				Date.parse(started_at ?? "") > Date.parse(pushed) &&
				passed(TESTED_STEP) &&
				passed(step)
			);
		});
		if (hasChange) {
			return run;
		}
	}
}

/** A green run looked at every push up to its own; a red one says so in a step. */
async function lookedAtAll(run: Run, jobsOf: JobsOf): Promise<boolean> {
	if (run.conclusion !== "failure") {
		return run.conclusion === "success";
	}
	const steps = (await jobsOf(run)).flatMap((job) => job.steps ?? []);
	return steps.some(
		({ conclusion, name }) => name === LOOKED_STEP && conclusion === "success"
	);
}

/**
 * The pushes to compare, oldest first, as [main before, pushed commit].
 * `line`: the commits of main, newest first, from the pushed one on. Every push
 * to main has a run, also when a newer push replaced it, so the commits of the
 * runs are where the pushes ended.
 */
export async function pushesToCheck(
	{ before, line, runs }: { before: string; line: string[]; runs: Run[] },
	jobsOf: JobsOf
): Promise<[string, string][]> {
	const [head] = line;
	if (!head) {
		return [];
	}
	const place = new Map(line.map((sha, i) => [sha, i]));
	const older = runs
		.filter((run) => ofMain(run) && (place.get(run.head_sha) ?? 0) > 0)
		.sort(
			(a, b) => (place.get(a.head_sha) ?? 0) - (place.get(b.head_sha) ?? 0)
		);
	const ends = [head];
	for (const run of older) {
		if (ends.at(-1) !== run.head_sha) {
			ends.push(run.head_sha);
		}
		if (await lookedAtAll(run, jobsOf)) {
			break;
		}
	}
	if (ends.length === 1) {
		return [[before, head]];
	}
	return ends
		.slice(1)
		.map((from, i): [string, string] => [from, ends[i] ?? head])
		.reverse();
}

async function api<T>(path: string): Promise<T> {
	const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
	const url = `${GITHUB_API_URL ?? "https://api.github.com"}/repos/${GITHUB_REPOSITORY}/${path}`;
	for (let left = TRIES - 1; ; left -= 1) {
		try {
			const answer = await fetch(url, {
				headers: {
					Accept: "application/vnd.github+json",
					Authorization: `Bearer ${GITHUB_TOKEN}`,
				},
			});
			if (answer.ok) {
				return (await answer.json()) as T;
			}
			throw new Error(`GitHub answered ${answer.status} to ${path}`);
		} catch (error) {
			if (left <= 0) {
				throw error;
			}
			await sleep(RETRY_MS);
		}
	}
}

const runsOf = async (workflow: string): Promise<Run[]> =>
	(
		await api<{ workflow_runs: Run[] }>(
			`actions/workflows/${workflow}/runs?branch=main&per_page=100`
		)
	).workflow_runs;

const fetchJobs: JobsOf = async ({ id }) =>
	(await api<{ jobs: Job[] }>(`actions/runs/${id}/jobs?per_page=100`)).jobs;

async function suites() {
	let passed: Passed = { desktop: "", game: "" };
	try {
		passed = await lastPassed(await runsOf("suites.yml"), fetchJobs);
	} catch (error) {
		console.error(`::warning::both suites run: ${error}`);
	}
	console.log(`game=${passed.game}\ndesktop=${passed.desktop}`);
}

async function tested(file: string, step: string) {
	try {
		const own = Number(process.env.GITHUB_RUN_ID);
		const runs = await runsOf(file);
		const by = await testedBy({ own, runs, step }, fetchJobs);
		if (by) {
			console.error(`::notice::run ${by.id} tested main with this change`);
			console.log("tested=true");
		}
	} catch (error) {
		console.error(`::warning::the test runs: ${error}`);
	}
}

async function undo(before: string, commit: string) {
	const log = spawnSync(["git", "rev-list", "--first-parent", commit]);
	if (log.exitCode !== 0) {
		throw new Error(log.stderr.toString());
	}
	const line = log.stdout.toString().trim().split("\n");
	const runs = await runsOf("undo-check.yml");
	let bad = 0;
	for (const [from, to] of await pushesToCheck(
		{ before, line, runs },
		fetchJobs
	)) {
		const undone = await undoneByPush(from, to);
		console.log(`${undone.length > 0 ? "UNDOES WORK" : "ok"}: ${from}..${to}`);
		if (undone.length > 0) {
			bad += 1;
			console.error(undoMessage(undone));
		}
	}
	const output = process.env.GITHUB_OUTPUT;
	if (output) {
		appendFileSync(output, "looked=true\n");
	}
	if (bad > 0) {
		process.exit(1);
	}
}

if (import.meta.main) {
	const [mode, before, commit] = process.argv.slice(2);
	if (mode === "suites") {
		await suites();
	} else if (mode === "tested" && before && commit) {
		await tested(before, commit);
	} else if (mode === "undo" && before && commit) {
		await undo(before, commit);
	} else {
		console.error(
			"usage: replaced.ts suites | tested <workflow file> <step> | undo <main before> <commit>"
		);
		process.exit(2);
	}
}
