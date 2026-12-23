#!/usr/bin/env bun
/**
 * Which systems a launcher release has (the gate job of
 * .github/workflows/desktop.yml), read from the run's own build jobs.
 *
 * Free Mac machines are often short. A Mac job that never got one ends
 * cancelled after 15 minutes, with no machine and no step, and GitHub's note
 * "The job was not acquired by Runner of type hosted". Only that lets the
 * release go on with Windows alone. A Mac build that ran and failed, one that
 * somebody cancelled and a missing job all stop the release, as does every
 * Windows build that did not pass.
 *
 * Writes `mac` (true or false) and `matrix` (the update job's) to
 * GITHUB_OUTPUT. Needs GH_TOKEN with `actions: read` and `checks: read`.
 *
 * `--updates` is the sign job's check of the update tests, by the same rule:
 * a test that ran out of time also ends cancelled, so the job's result alone
 * cannot tell it from a Mac test that never got a machine.
 */
import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

export interface BuildJob {
	conclusion: string | null;
	id: number;
	name: string;
	runner_id: number | null;
	steps?: unknown[];
}

export const WINDOWS_JOB = "build (windows-x86_64)";
export const MAC_JOB = "build (darwin-aarch64)";
export const WINDOWS_UPDATE_JOB = "update (windows-latest, windows-x86_64)";
export const MAC_UPDATE_JOB = "update (macos-latest, darwin-aarch64)";

const NO_MACHINE = "The job was not acquired by Runner";
const NOTE_TRIES = 4;
const NOTE_WAIT_MS = 5000;

const WINDOWS = { platform: "windows-latest", "updater-key": "windows-x86_64" };
const MAC = { platform: "macos-latest", "updater-key": "darwin-aarch64" };

/** The run's one job of that name. */
function jobNamed(jobs: readonly BuildJob[], name: string): BuildJob {
	const found = jobs.filter((job) => job.name === name);
	if (found.length !== 1 || !found[0]) {
		throw new Error(`expected one job "${name}", found ${found.length}`);
	}
	return found[0];
}

/** Cancelled before a machine took it: no machine, no step. */
const neverStarted = (job: BuildJob) =>
	job.conclusion === "cancelled" && !job.runner_id && !job.steps?.length;

type NotesOf = (job: BuildJob) => Promise<readonly string[]>;

/** True: passed. False: the Mac job never got a machine. Else throws. */
async function macPassed(
	mac: BuildJob,
	notesOf: NotesOf,
	what: string
): Promise<boolean> {
	if (mac.conclusion === "success") {
		return true;
	}
	if (neverStarted(mac)) {
		const notes = await notesOf(mac);
		if (notes.some((note) => note.includes(NO_MACHINE))) {
			return false;
		}
	}
	throw new Error(`the Mac ${what} ended ${mac.conclusion}`);
}

/**
 * True: the release has a Mac build. False: the Mac job never got a machine.
 * Anything else throws. `notesOf` reads GitHub's notes on a job.
 */
export async function hasMacBuild(
	jobs: readonly BuildJob[],
	notesOf: NotesOf
): Promise<boolean> {
	const windows = jobNamed(jobs, WINDOWS_JOB);
	if (windows.conclusion !== "success") {
		throw new Error(`the Windows build ended ${windows.conclusion}`);
	}
	return await macPassed(jobNamed(jobs, MAC_JOB), notesOf, "build");
}

/**
 * Throws unless the Windows update test passed, and with a Mac build the Mac
 * one passed or never got a machine. True: every test passed.
 */
export async function updatesPassed(
	jobs: readonly BuildJob[],
	mac: boolean,
	notesOf: NotesOf
): Promise<boolean> {
	const windows = jobNamed(jobs, WINDOWS_UPDATE_JOB);
	if (windows.conclusion !== "success") {
		throw new Error(`the Windows update test ended ${windows.conclusion}`);
	}
	if (!mac) {
		return true;
	}
	return await macPassed(
		jobNamed(jobs, MAC_UPDATE_JOB),
		notesOf,
		"update test"
	);
}

/** The update job's matrix: the systems that have a build. */
export const updateMatrix = (mac: boolean) => ({
	include: mac ? [WINDOWS, MAC] : [WINDOWS],
});

async function github<T>(path: string): Promise<T> {
	const { GH_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY } = process.env;
	const response = await fetch(
		`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`,
		{ headers: { authorization: `Bearer ${GH_TOKEN}` } }
	);
	if (!response.ok) {
		throw new Error(`GitHub answered ${response.status} for ${path}`);
	}
	return (await response.json()) as T;
}

/** GitHub may write the note a moment after the job ends. */
async function readNotes(job: BuildJob): Promise<string[]> {
	for (let tried = 1; ; tried += 1) {
		const notes = await github<{ message: string | null }[]>(
			`check-runs/${job.id}/annotations`
		);
		if (notes.length > 0 || tried === NOTE_TRIES) {
			return notes.map(({ message }) => message ?? "");
		}
		await sleep(NOTE_WAIT_MS);
	}
}

const runJobs = async () =>
	(
		await github<{ jobs: BuildJob[] }>(
			`actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100`
		)
	).jobs;

if (import.meta.main && process.argv.includes("--updates")) {
	const mac = process.env.MAC === "true";
	if (!(await updatesPassed(await runJobs(), mac, readNotes))) {
		console.log(
			"::warning::GitHub had no free Mac machine for the update test: the Mac build goes out without it"
		);
	}
} else if (import.meta.main) {
	const jobs = await runJobs();
	const mac = await hasMacBuild(jobs, readNotes);
	if (!mac) {
		console.log(
			"::warning::GitHub had no free Mac machine: this release is Windows only, and Macs stay on their last version"
		);
	}
	appendFileSync(
		process.env.GITHUB_OUTPUT ?? "/dev/stdout",
		`mac=${mac}\nmatrix=${JSON.stringify(updateMatrix(mac))}\n`
	);
}
