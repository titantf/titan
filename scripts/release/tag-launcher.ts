#!/usr/bin/env bun
/**
 * Tags a launcher release, and only a commit whose checks have passed (#3076).
 *
 *   bun scripts/release/tag-launcher.ts          tags and pushes
 *   bun scripts/release/tag-launcher.ts --dry    only says what it would do
 *
 * A pushed `desktop-v*` tag can never be used again, and desktop.yml runs the
 * checks after it: a red check costs the version number. So this takes the
 * newest commit of main where "CI suites" built and tested the launcher, and
 * tags that one. UI tests that failed only warn, as in desktop.yml.
 *
 * Needs `gh`, signed in as a repository admin (the tag ruleset), and a clone.
 * It imports nothing of the repository, so an old checkout can run main's:
 *   git show origin/main:scripts/release/tag-launcher.ts > tag.ts && bun tag.ts
 */
import { semver, spawnSync } from "bun";

const REPO = "titantf/titan";
const TAG = "desktop-v";
const CONFIG = "apps/desktop/src-tauri/tauri.conf.json";
const SUITE = "Desktop / ";
/** The one part whose tests do not stop a release (desktop-check.yml, #1179). */
const UI_E2E = `${SUITE}ui-e2e`;
/** Its step that may fail; a job that is cut off or never set up may not. */
export const UI_TESTS = "bun run test:e2e:desktop";
/** Pages of finished runs, 100 each, that it reads before it gives up. */
const MAX_PAGES = 5;

export interface SuiteRun {
	conclusion: string | null;
	event: string;
	head_sha: string;
	html_url: string;
	id: number;
	run_attempt: number;
}

export interface SuiteJob {
	conclusion: string | null;
	name: string;
	steps?: { conclusion: string | null; name: string }[];
}

export interface Tested {
	run: SuiteRun;
	/** UI tests failed: the release goes on, but somebody has to look. */
	uiRed: boolean;
}

const green = ({ conclusion }: { conclusion: string | null }) =>
	conclusion === "success";

/** The UI e2e ran, and nothing but its tests failed. */
function onlyTestsRed({ conclusion, name, steps = [] }: SuiteJob): boolean {
	const red = steps.filter((step) => step.conclusion === "failure");
	return (
		name.startsWith(UI_E2E) &&
		conclusion === "failure" &&
		red.length > 0 &&
		red.every((step) => step.name.includes(UI_TESTS))
	);
}

/** What a run says about the launcher; null when it skipped or failed it. */
export function launcherChecks(jobs: SuiteJob[]): { uiRed: boolean } | null {
	const own = jobs.filter(({ name }) => name.startsWith(SUITE));
	if (
		own.length === 0 ||
		!own.every((job) => green(job) || onlyTestsRed(job))
	) {
		return null;
	}
	return { uiRed: !own.every(green) };
}

/** Its list of jobs is whole, and main's own: a fork can have a branch `main`. */
const readable = ({ conclusion, event, run_attempt }: SuiteRun): boolean =>
	event !== "pull_request" &&
	(conclusion === "success" ||
		// A second try lists only a part of the jobs of a red run.
		(conclusion === "failure" && run_attempt === 1));

/** The newest run of main, `runs` being newest first, that passed the launcher. */
export async function newestTested(
	runs: SuiteRun[],
	readJobs: (suite: SuiteRun) => Promise<SuiteJob[]>
): Promise<Tested | null> {
	for (const suite of runs.filter(readable)) {
		const checks = launcherChecks(await readJobs(suite));
		if (checks) {
			return { run: suite, ...checks };
		}
	}
	return null;
}

/** Why this version cannot be tagged; null when it can. */
export function refusal({
	notes,
	tags,
	version,
}: {
	/** The text of release-notes/<version>.md; empty when there is none. */
	notes: string;
	tags: string[];
	version: string;
}): string | null {
	const newest = tags
		.filter((tag) => tag.startsWith(TAG))
		.map((tag) => tag.slice(TAG.length))
		.sort(semver.order)
		.at(-1);
	if (newest && semver.order(version, newest) <= 0) {
		return `${version} is not newer than the last tag, ${TAG}${newest}. Raise the version, push it to main and wait for its "CI suites" run.`;
	}
	if (!notes.trim()) {
		return `apps/desktop/release-notes/${version}.md is missing or empty.`;
	}
	return null;
}

/** The output of a command; throws with what it said when it fails. */
function run(command: string[]): string {
	const { exitCode, stderr, stdout } = spawnSync(command);
	if (exitCode !== 0) {
		throw new Error(`${command.join(" ")}\n${stderr.toString().trim()}`);
	}
	return stdout.toString();
}

const api = <T>(path: string): T =>
	JSON.parse(run(["gh", "api", `repos/${REPO}/actions/${path}`])) as T;

const jobsOf = ({ id }: SuiteRun): Promise<SuiteJob[]> =>
	Promise.resolve(
		api<{ jobs: SuiteJob[] }>(`runs/${id}/jobs?per_page=100`).jobs
	);

/** A file of a commit; empty when the commit does not have it. */
function fileOf(commit: string, path: string): string {
	const { exitCode, stdout } = spawnSync(["git", "show", `${commit}:${path}`]);
	return exitCode === 0 ? stdout.toString() : "";
}

function remoteTags(): string[] {
	return run(["git", "ls-remote", "--tags", "--refs", "origin", `${TAG}*`])
		.split("\n")
		.flatMap((line) => line.split("refs/tags/").slice(1));
}

async function findTested(): Promise<Tested> {
	for (let page = 1; page <= MAX_PAGES; page += 1) {
		const { workflow_runs } = api<{ workflow_runs: SuiteRun[] }>(
			`workflows/suites.yml/runs?branch=main&status=completed&per_page=100&page=${page}`
		);
		const tested = await newestTested(workflow_runs, jobsOf);
		if (tested) {
			return tested;
		}
	}
	throw new Error(
		`None of the last ${MAX_PAGES * 100} "CI suites" runs of main passed the launcher's checks.`
	);
}

async function main(dry: boolean) {
	run(["git", "fetch", "--quiet", "--no-tags", "origin", "main"]);
	const tested = await findTested();
	const commit = tested.run.head_sha;
	// Fails when it is not on main any more.
	run(["git", "merge-base", "--is-ancestor", commit, "origin/main"]);
	const { version } = JSON.parse(fileOf(commit, CONFIG)) as { version: string };
	console.log(
		`Newest commit with a tested launcher: ${commit.slice(0, 8)}, version ${version}\n${tested.run.html_url}`
	);
	if (tested.uiRed) {
		console.warn(
			"Some of its UI tests failed. That does not stop a release: look at them."
		);
	}
	const no = refusal({
		notes: fileOf(commit, `apps/desktop/release-notes/${version}.md`),
		tags: remoteTags(),
		version,
	});
	if (no) {
		throw new Error(no);
	}
	const tag = `${TAG}${version}`;
	if (dry) {
		console.log(`Would tag it ${tag}.`);
		return;
	}
	run(["git", "push", "origin", `${commit}:refs/tags/${tag}`]);
	console.log(`Tagged ${tag}: the "Desktop release" run starts now.`);
}

if (import.meta.main) {
	try {
		await main(process.argv.includes("--dry"));
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}
