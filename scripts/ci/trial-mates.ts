// One check of up to four trials in one job (try.yml, #991): a test group, the type check
// or the build. On 2 January 166 trial jobs waited two hours for their lines, and 9 in 10
// pass. So a job that starts takes up to three trials along whose same job still waits:
// all changes go on the newest of their base commits and are checked once. Passed: each
// of them has passed, and its own job, when its turn comes, finds the artifact
// trial-passed-<run>-<part> and ends. Failed: this job checks its own change alone, as
// before, and says nothing about the others (trial-together.sh).
//
// The others are picked at random: a change that fails would otherwise, as the oldest,
// spoil every group until its turn. One that does not fit with the rest is left out.
// Run in the repository, without changes, by a copy of this folder outside it (the change
// may start from a commit that has no such file). Exit 1: the folder is in an unknown state.
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, type TrialJob } from "./trial-lines";

/** More at once saves little and fails more often: each extra change fails 1 time in 10. */
export const MATES = 3;

/** Trials looked at, one request each: the repository has 1,000 an hour for all runs. */
const LOOKS = 6;

/** Trials from before this do not look for the artifact of a test, or of any part: not taken along. */
const SINCE_TESTS = "2027-01-02T09:30:00Z";
const SINCE_ALL = "2027-01-02T11:48:00Z";

/** What a job checks: `tests-<group>`, `types` or `build`, as in trialJobs(). */
const groupOf = (part: string): number | null =>
	part.startsWith("tests-") ? Number(part.slice("tests-".length)) : null;

const TITLE =
	/^Try ([0-9a-f]{40}):([0-9a-f]{40}) \| ([a-z ]*) \| (\[[\d, ]*\]|auto)$/;

export interface Trial {
	base: string;
	blob: string;
	id: number;
}

interface Run {
	created_at: string;
	display_title: string;
	id: number;
	status: string;
}

/**
 * The open trials that ask for this part; `own` is the run that asks. One that chose its
 * parts itself (auto, trial-scope.ts) may have it: waits() sees whether it does.
 */
export function candidates(runs: Run[], part: string, own: number): Trial[] {
	const group = groupOf(part);
	const since = group === null ? SINCE_ALL : SINCE_TESTS;
	return runs.flatMap(({ created_at, display_title, id, status }) => {
		const [, base, blob, parts, groups] = TITLE.exec(display_title) ?? [];
		const open = status !== "completed" && created_at > since;
		if (!(base && blob && groups && open) || id === own) {
			return [];
		}
		const words = parts?.split(" ") ?? [];
		const asked =
			(words.includes("auto") ||
				words.includes(group === null ? part : "tests")) &&
			(group === null ||
				groups === "auto" ||
				(JSON.parse(groups) as number[]).includes(group));
		return asked ? [{ base, blob, id }] : [];
	});
}

/**
 * True when this part of the trial still waits for its line. Group 0 of a change
 * without server code runs other tests (NO_SERVER in test-group.sh): such a trial has
 * no other group, so it is not taken along.
 */
export function waits(jobs: TrialJob[], part: string): boolean {
	const group = groupOf(part);
	const has = (start: string, status?: string) =>
		jobs.some(
			(job) => job.name.startsWith(start) && (!status || job.status === status)
		);
	if (group === null) {
		return has(part === "types" ? "Type check," : "Build,", "pending");
	}
	return (
		has(`Tests (${group}),`, "pending") && (group !== 0 || has("Tests (1),"))
	);
}

export function shuffled<T>(list: T[], random = Math.random): T[] {
	const left = [...list];
	const mixed: T[] = [];
	while (left.length > 0) {
		mixed.push(...left.splice(Math.floor(random() * left.length), 1));
	}
	return mixed;
}

function git(...args: string[]): string {
	const { status, stderr, stdout } = spawnSync("git", args, {
		encoding: "utf8",
		maxBuffer: 256_000_000,
	});
	if (status !== 0) {
		throw new Error(`git ${args[0]}: ${stderr.trim().slice(0, 500)}`);
	}
	return stdout.trim();
}

async function patchFile(blob: string): Promise<string> {
	const { GH_TOKEN, GITHUB_REPOSITORY, RUNNER_TEMP } = process.env;
	const answer = await fetch(
		`https://api.github.com/repos/${GITHUB_REPOSITORY}/git/blobs/${blob}`,
		{
			headers: {
				Accept: "application/vnd.github.raw+json",
				Authorization: `Bearer ${GH_TOKEN}`,
			},
			signal: AbortSignal.timeout(20_000),
		}
	);
	if (!answer.ok) {
		throw new Error(`GitHub answered ${answer.status} for a change`);
	}
	const { status, stdout } = spawnSync("xz", ["-dc"], {
		input: Buffer.from(await answer.arrayBuffer()),
		maxBuffer: 512_000_000,
	});
	if (status !== 0) {
		throw new Error("a change cannot be unpacked");
	}
	const file = join(RUNNER_TEMP ?? "/tmp", `${blob}.patch`);
	writeFileSync(file, stdout);
	return file;
}

/** Puts one change on top of the others; false, and nothing changed, when it does not fit. */
async function add(trial: Trial): Promise<boolean> {
	const before = git("write-tree");
	try {
		git("apply", "--3way", "--index", "--binary", await patchFile(trial.blob));
		return true;
	} catch (error) {
		console.log(`left out: ${trial.id || "this change"} (${error})`);
		git("read-tree", "--reset", "-u", before);
		return false;
	}
}

async function waitingTrials(part: string, own: number): Promise<Trial[]> {
	const { workflow_runs } = await api<{ workflow_runs: Run[] }>(
		"workflows/try.yml/runs?per_page=100"
	);
	const found: Trial[] = [];
	const list = shuffled(candidates(workflow_runs, part, own));
	for (const trial of list.slice(0, LOOKS)) {
		const { jobs } = await api<{ jobs: TrialJob[] }>(
			`runs/${trial.id}/jobs?per_page=100`
		);
		if (waits(jobs, part)) {
			found.push(trial);
		}
		if (found.length === MATES) {
			break;
		}
	}
	return found;
}

/** The trials that are in the folder now, next to this one; none: the folder is as it was. */
async function together(own: Trial, part: string): Promise<Trial[]> {
	const mates = await waitingTrials(part, own.id);
	if (mates.length === 0) {
		return [];
	}
	const start = git("rev-parse", "HEAD");
	const bases = [...new Set([own, ...mates].map(({ base }) => base))];
	git("fetch", "-q", "--depth=1", "origin", ...bases);
	const age = (base: string) => Number(git("log", "-1", "--format=%ct", base));
	const newest = bases.reduce((a, b) => (age(b) > age(a) ? b : a));
	git("checkout", "-q", "--detach", newest);
	const added: Trial[] = [];
	if (await add({ ...own, id: 0 })) {
		for (const mate of mates) {
			if (await add(mate)) {
				added.push(mate);
			}
		}
	}
	if (added.length === 0) {
		git("reset", "-q", "--hard");
		git("checkout", "-q", "--detach", start);
	}
	return added;
}

if (import.meta.main) {
	const { GITHUB_OUTPUT, GITHUB_RUN_ID, PART, PATCH } = process.env;
	const [base = "", blob = ""] = (PATCH ?? "").split(":");
	const added = await together(
		{ base, blob, id: Number(GITHUB_RUN_ID) },
		PART ?? ""
	);
	console.log(
		added.length > 0
			? `On ${git("log", "-1", "--format=%h %s")}, with the changes of the trials ${added.map(({ id }) => id).join(", ")}`
			: "No other trial to check together with"
	);
	if (GITHUB_OUTPUT) {
		const ids = added.map(({ id }, i) => `mate${i + 1}=${id}\n`);
		appendFileSync(GITHUB_OUTPUT, ids.join(""));
	}
}
