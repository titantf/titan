// Tells us when a workflow stays red on main (failed-workflows.yml, #5280). The checks
// that run on a timer, or only when some files change, turned red in the Actions list
// and nobody heard of it: the launcher packs were red for a day and a half. One issue
// for each workflow: opened when it has been red for WAIT_HOURS, closed with the run
// that passes. The same issue opens again when it fails within DAYS after that.
// A test on a game server runs after the push and its author does not wait for it (#7103):
// its issue comes at once and names the changes since the last run that passed.
import { readFileSync } from "node:fs";
import { spawnSync } from "bun";

import { inLines } from "./server-lines";
import { pushPaths, takesPatch } from "./server-tests";

/** A push that breaks something is mostly put right within this time. */
export const WAIT_HOURS = 3;

/** How far back it looks for failures and for its own closed issues. */
export const DAYS = 14;

/** New issues in one go, so that a bad hour at GitHub does not fill the list. */
export const MOST_NEW = 5;

/** ci.yml: every push is followed by whoever pushed it. The other one is this workflow. */
const LEFT_OUT = new Set(["ci.yml", "failed-workflows.yml"]);

/** Runs somebody started by hand are left out: they see the result themselves. */
const EVENTS = ["schedule", "push", "release", "workflow_run"];
/** Another workflow started it, such as the plugin releases: nobody sees those (#6596). */
const BOT = "github-actions[bot]";
const BY_HAND = "workflow_dispatch";
const RED = ["failure", "timed_out", "startup_failure"];

const HOUR = 3_600_000;
const JOBS_NAMED = 10;
const CHANGES_NAMED = 10;
/** One commit for changeLines(): hash, author, title and text. */
const LOG = "%h%x1f%an%x1f%s%x1f%b%x1e";
const ISSUES = /\b(?:refs|closes|fixes)\b[^\n]*/gi;
const ISSUE = /#\d+/g;
const MARK = /<!-- failed-workflow:([\w.-]+) -->/;
const RUN_PART = /\/actions\/runs\/.*$/;
const FILE = /^\.github\/workflows\/([\w.-]+)/;

export interface Run {
	actor?: { login: string } | null;
	conclusion: string | null;
	created_at: string;
	event: string;
	head_branch: string | null;
	head_sha: string;
	html_url: string;
	id: number;
	name: string;
	path: string;
	updated_at: string;
}

export interface Issue {
	body: string | null;
	closed_at: string | null;
	number: number;
	state: string;
}

export type Step = "close" | "none" | "open" | "reopen";

/** "launcher-packs.yml", or null for a run that has no file here (GitHub's own ones). */
export const fileOf = (path: string): string | null =>
	FILE.exec(path)?.[1] ?? null;

/** The workflow an issue is about, null when this script did not write it. */
export const workflowOf = (issue: Issue): string | null =>
	MARK.exec(issue.body ?? "")?.[1] ?? null;

/** desktop.yml and android.yml publish the launcher and the phone app on a push of these tags. */
const APP_TAG = /^(?:desktop|android)-v/;

/** A run of the published code: a release names its tag as the branch. */
const isMain = ({ event, head_branch }: Run): boolean =>
	head_branch === "main" ||
	event === "release" ||
	(event === "push" && APP_TAG.test(head_branch ?? ""));

const startedItself = ({ actor, event }: Run): boolean =>
	EVENTS.includes(event) || (event === BY_HAND && actor?.login === BOT);

/** The files of the workflows that failed on main, each once. */
export function failedFiles(runs: Run[]): string[] {
	const files = runs.filter(isMain).map(({ path }) => fileOf(path));
	return [
		...new Set(files.filter((file) => file !== null && !LEFT_OUT.has(file))),
	] as string[];
}

/**
 * The runs that say whether the workflow works, newest first. A cancelled or skipped run
 * says nothing, and neither does a failure of a run by hand; one by hand that passes does.
 */
export function results(runs: Run[]): Run[] {
	return runs
		.filter(
			(run) =>
				isMain(run) &&
				(run.conclusion === "success" ||
					(RED.includes(run.conclusion ?? "") && startedItself(run)))
		)
		.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/**
 * The issue of each workflow: the open one, else the one closed last.
 */
export function issuesByWorkflow(issues: Issue[]): Map<string, Issue> {
	const found = new Map<string, Issue>();
	for (const issue of issues) {
		const file = workflowOf(issue);
		const other = file ? found.get(file) : undefined;
		const newer =
			!other ||
			issue.state === "open" ||
			(other.state !== "open" &&
				(issue.closed_at ?? "") > (other.closed_at ?? ""));
		if (file && newer) {
			found.set(file, issue);
		}
	}
	return found;
}

/** The end of the first failure since the last run that passed: a check that fails every hour is red all day. */
function redSince(newestFirst: Run[]): number {
	const passed = newestFirst.findIndex((run) => run.conclusion === "success");
	const row = passed < 0 ? newestFirst : newestFirst.slice(0, passed);
	return Date.parse(row.at(-1)?.updated_at ?? "");
}

/**
 * The run that failed just now while the issue was open already, and the result before it:
 * what came between them can be of somebody who was not told yet.
 */
export function failedAgain(
	newestFirst: Run[],
	issue: Issue | undefined,
	ended: number
): { before: Run | undefined; run: Run } | undefined {
	const place = newestFirst.findIndex(({ id }) => id === ended);
	const run = newestFirst[place];
	if (
		run &&
		run.conclusion !== "success" &&
		issue?.state === "open" &&
		!issue.body?.includes(`/actions/runs/${ended})`)
	) {
		return { before: newestFirst[place + 1], run };
	}
}

/** What to do for one workflow. A failure from before its issue was closed is known. */
export function nextStep(
	newestFirst: Run[],
	issue: Issue | undefined,
	now: number,
	waitHours = WAIT_HOURS
): Step {
	const [run] = newestFirst;
	if (!run) {
		return "none";
	}
	const open = issue?.state === "open";
	if (run.conclusion === "success") {
		return open ? "close" : "none";
	}
	if (open || now - redSince(newestFirst) < waitHours * HOUR) {
		return "none";
	}
	if (!issue) {
		return "open";
	}
	return Date.parse(run.created_at) > Date.parse(issue.closed_at ?? "")
		? "reopen"
		: "none";
}

const at = (time: string): string =>
	`${time.slice(0, 16).replace("T", " ")} UTC`;

/** The failed run in one line, with the jobs that failed. */
export function failure(run: Run, jobs: string[]): string {
	const more = jobs.length - JOBS_NAMED;
	const names = jobs
		.slice(0, JOBS_NAMED)
		.map((name) => `\`${name.replaceAll("`", "'")}\``)
		.join(", ");
	const failed = names
		? ` Failed: ${names}${more > 0 ? ` and ${more} more` : ""}.`
		: "";
	return `[Run ${run.id}](${run.html_url}) of ${at(run.created_at)} (${run.event}).${failed}`;
}

/**
 * The changes in `git log --format=LOG`, one line each. Their issues stand outside the
 * code marks: GitHub then shows this issue there too, where the author sees it.
 */
export function changeLines(log: string): string[] {
	const all = log
		.split("\x1e")
		.map((text) => text.trim())
		.filter(Boolean)
		.map((text) => {
			const [sha, author = "", title = "", body = ""] = text.split("\x1f");
			const issues = new Set(
				(body.match(ISSUES) ?? []).flatMap((line) => line.match(ISSUE) ?? [])
			);
			const named = issues.size > 0 ? `, for ${[...issues].join(", ")}` : "";
			return `- ${sha} \`${title.replaceAll("`", "'")}\` by ${author.replaceAll("@", "")}${named}`;
		});
	const more = all.length - CHANGES_NAMED;
	return more > 0
		? [...all.slice(0, CHANGES_NAMED), `- and ${more} older ones`]
		: all;
}

/** Nothing when the changes are not known. */
const suspects = (
	changes: string[],
	since = "the last run that passed"
): string[] =>
	changes.length > 0
		? [
				"",
				`**Changes since ${since}.** Is one of them yours? Look at the run. A push that mends it starts the test again; when only the machine was at fault, run its failed jobs again.`,
				"",
				...changes,
			]
		: [];

/** Title and text of a new issue. `atOnce`: a test on a game server. */
export function newIssue(
	file: string,
	run: Run,
	jobs: string[],
	{ atOnce = false, changes = [] as string[] } = {}
) {
	const late = atOnce
		? ""
		: `, and it was not put right within ${WAIT_HOURS} hours`;
	return {
		body: [
			`<!-- failed-workflow:${file} -->`,
			`**Problem.** The newest result of [${file}](${run.html_url.replace(RUN_PART, "/actions/workflows/")}${file}) on main is a failure${late}.`,
			"",
			failure(run, jobs),
			...suspects(changes),
			"",
			"**Done when.** The workflow passes on main. This issue then closes by itself, with the run.",
		].join("\n"),
		labels: ["type:bug", "priority:medium", "area:infra"],
		title: `Failing on main: ${run.name}`,
	};
}

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
	const { GH_TOKEN, GITHUB_REPOSITORY } = process.env;
	const answer = await fetch(
		`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`,
		{
			body: body && JSON.stringify(body),
			headers: {
				Accept: "application/vnd.github+json",
				Authorization: `Bearer ${GH_TOKEN}`,
			},
			method,
			signal: AbortSignal.timeout(20_000),
		}
	);
	if (!answer.ok) {
		throw new Error(`GitHub answered ${answer.status} to ${method} ${path}`);
	}
	return (await answer.json()) as T;
}

const runsOf = async (path: string): Promise<Run[]> =>
	(await api<{ workflow_runs: Run[] }>(path)).workflow_runs;

async function failedJobs(run: Run): Promise<string[]> {
	const { jobs } = await api<{
		jobs: { conclusion: string | null; name: string }[];
	}>(`actions/runs/${run.id}/jobs?per_page=100`);
	return jobs
		.filter(({ conclusion }) => RED.includes(conclusion ?? ""))
		.map(({ name }) => name);
}

/** What came to main between two runs of a workflow, in the files that start it. */
function changesBetween(older: Run, newer: Run, paths: string[]): string[] {
	const git = (...args: string[]) => {
		const { exitCode, stderr, stdout } = spawnSync(["git", ...args]);
		if (exitCode !== 0) {
			throw new Error(`git ${args[0]}: ${stderr.toString()}`);
		}
		return stdout.toString();
	};
	// The checkout holds one commit. A day more than needed: a commit is older than its push.
	const since = new Date(Date.parse(older.created_at) - 24 * HOUR);
	try {
		git(
			"fetch",
			"-q",
			"--filter=blob:none",
			`--shallow-since=${since.toISOString()}`,
			"origin",
			"main"
		);
		return changeLines(
			git(
				"log",
				"--no-merges",
				`--format=${LOG}`,
				`${older.head_sha}..${newer.head_sha}`,
				"--",
				...paths.map((path) => `:(glob)${path}`)
			)
		);
	} catch (error) {
		console.error(`::warning::the issue names no changes: ${error}`);
		return [];
	}
}

const textOf = (file: string): string => {
	try {
		return readFileSync(`.github/workflows/${file}`, "utf8");
	} catch {
		return ""; // no longer on main
	}
};

/**
 * The runs of a workflow to look at. One by hand can have tested a change that is not on
 * main, when the workflow takes one: its pass says nothing about main.
 */
export const runsPath = (file: string, workflow: string): string =>
	`actions/workflows/${file}/runs?status=completed${
		inLines(workflow) && takesPatch(workflow) ? "&event=push" : ""
	}&per_page=50`;

async function tellAgain(
	file: string,
	run: Run,
	before: Run | undefined,
	issue: Issue | undefined
): Promise<void> {
	const changes = before
		? changesBetween(before, run, pushPaths(textOf(file)))
		: [];
	const body = [
		`Still fails. ${failure(run, await failedJobs(run))}`,
		...suspects(changes, "the run before"),
	].join("\n");
	await api(`issues/${issue?.number}/comments`, "POST", { body });
}

async function act(
	step: Step,
	file: string,
	newestFirst: Run[],
	issue: Issue | undefined
): Promise<void> {
	const [run] = newestFirst;
	if (!run) {
		return;
	}
	const workflow = textOf(file);
	const atOnce = inLines(workflow);
	const passed = newestFirst.find(({ conclusion }) => conclusion === "success");
	const changes =
		atOnce && passed && step !== "close"
			? changesBetween(passed, run, pushPaths(workflow))
			: [];
	if (step === "open") {
		const jobs = await failedJobs(run);
		await api("issues", "POST", newIssue(file, run, jobs, { atOnce, changes }));
		return;
	}
	const reopen = step === "reopen";
	const body = reopen
		? [
				`Fails again. ${failure(run, await failedJobs(run))}`,
				...suspects(changes),
			].join("\n")
		: `Passes again: [run ${run.id}](${run.html_url}) of ${at(run.created_at)}.`;
	const path = `issues/${issue?.number}`;
	await api(`${path}/comments`, "POST", { body });
	await api(path, "PATCH", { state: reopen ? "open" : "closed" });
}

if (import.meta.main) {
	const dry = process.env.DRY === "true";
	const now = Date.now();
	const since = new Date(now - DAYS * 24 * HOUR).toISOString();
	const own = "creator=github-actions%5Bbot%5D&per_page=100";
	const [open, closed, ...failed] = await Promise.all([
		api<Issue[]>(`issues?state=open&${own}`),
		api<Issue[]>(`issues?state=closed&since=${since}&${own}`),
		...[...EVENTS, `${BY_HAND}&actor=${encodeURIComponent(BOT)}`].flatMap(
			(event) =>
				RED.map((status) =>
					runsOf(
						`actions/runs?event=${event}&status=${status}&created=%3E%3D${since}&per_page=100`
					)
				)
		),
	]);
	const issues = issuesByWorkflow([...open, ...closed]);
	const watched = [...issues]
		.filter(([, { state }]) => state === "open")
		.map(([file]) => file);
	const files = [...new Set([...failedFiles(failed.flat()), ...watched])];
	const looks = await Promise.all(
		files.map(async (file) => {
			const workflow = textOf(file);
			const newestFirst = results(await runsOf(runsPath(file, workflow)));
			const issue = issues.get(file);
			const wait = inLines(workflow) ? 0 : WAIT_HOURS;
			const step = nextStep(newestFirst, issue, now, wait);
			return { file, issue, newestFirst, step };
		})
	);
	let opened = 0;
	for (const { file, issue, newestFirst, step } of looks) {
		const [run] = newestFirst;
		const again = failedAgain(newestFirst, issue, Number(process.env.ENDED));
		if (again && step === "none" && !dry) {
			await tellAgain(file, again.run, again.before, issue);
		}
		const result = `${file}: ${run?.conclusion ?? "no result"} ${run?.created_at ?? ""}`;
		opened += step === "open" ? 1 : 0;
		const late = step === "open" && opened > MOST_NEW;
		console.log(`${result}, ${late ? "open next time" : step}`);
		if (step !== "none" && !(dry || late)) {
			// One at a time: GitHub asks for that when something is written.
			await act(step, file, newestFirst, issue);
		}
	}
	console.log(`${files.length} workflows looked at${dry ? ", dry run" : ""}`);
}
