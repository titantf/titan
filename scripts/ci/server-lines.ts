// The lines of a test on a real game server: `lines=["3"]`, one per job, for
// `game-server-tests-<n>` (list in ci.yml). With a fixed line per workflow a push waited
// 26 minutes behind two others while the line next to it stood empty (#2980). A job gets
// the line with the fewest jobs in it; a long measurement waits in a line of its own.
// Two of these tests at once, not six as before: pushes and trials waited for the
// machines (#991). Workflows with a fixed line count
// too: theirs is read from their file, that of the others from the end of the job's name
// ("..., line 3").
// Used by .github/workflows/server-lines.yml.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";

import { api, type TrialJob } from "./trial-lines";

type Kind = "long" | "short";

export const LINES: Record<Kind, string[]> = {
	long: ["long"],
	short: ["1"],
};

const FOLDER = ".github/workflows";
const CHOOSES = "uses: ./.github/workflows/server-lines.yml";
// Lines 2 to 4 and long-2 are closed; runs from before that still name them.
const NAMED = /, (?:line )?(long-2|long|[1-4])\)?$/;
// Not a comment: that of ci.yml names all lines, and all its jobs counted in line 1.
const IN_LINE = /^ *concurrency: .*game-server-tests-/m;
const FIXED = /^ *concurrency: .*game-server-tests-(long-2|long|[1-4])\b/m;
const COUNT = /^ +with: \{ jobs: (\d+) \}/m;
const LONG = /^ +with: \{.*\blong: true\b.*\}/m;
const OPEN = ["in_progress", "queued", "pending"];

export interface OpenRun {
	/** Name of the workflow file, such as `slender-items.yml`. */
	file: string;
	id: number;
	jobs: TrialJob[];
	/** The workflow file the run started with, when that one had a fixed line. */
	workflow?: string;
}

interface ListedRun {
	head_sha: string;
	id: number;
	path: string;
	status: string;
}

export interface Ask {
	count: number;
	kind: Kind;
}

/** The lines that a workflow asks for; undefined for one with a fixed line. */
export const asksFor = (workflow: string): Ask | undefined =>
	workflow.includes(CHOOSES)
		? {
				count: Number(COUNT.exec(workflow)?.[1] ?? 1),
				kind: LONG.test(workflow) ? "long" : "short",
			}
		: undefined;

/** The workflows with a job in one of these lines. */
export const inLines = (workflow: string): boolean =>
	workflow.includes(CHOOSES) || IN_LINE.test(workflow);

/**
 * True for a run from before its workflow chose a line: its open job shows none. Counted
 * as "no line yet", two long tests waited 2 and 4 hours in a line that looked empty (#2980).
 */
export const isOlder = (workflow: string, jobs: TrialJob[]): boolean =>
	asksFor(workflow) !== undefined &&
	!jobs.some(({ name }) => name.endsWith("Choose")) &&
	jobs.some(({ name, status }) => status !== "completed" && !NAMED.test(name));

/**
 * The lines for the jobs of run `own`. A push starts several tests at once, which do
 * not see each other's choice yet: all give the older runs their lines first, by number.
 */
export function chooseServerLines(
	{ own, ...ask }: Ask & { own: number },
	runs: OpenRun[],
	workflows: Map<string, string>,
	open: Record<Kind, string[]> = LINES
): string[] {
	const work = new Map<string, number>();
	const add = (line: string, share: number) =>
		work.set(line, (work.get(line) ?? 0) + share);
	const undecided: OpenRun[] = [];
	for (const run of runs) {
		const workflow = run.workflow ?? workflows.get(run.file) ?? "";
		const fixed = asksFor(workflow) ? undefined : FIXED.exec(workflow)?.[1];
		const lines = run.jobs.map(({ name }) => NAMED.exec(name)?.[1] ?? fixed);
		if (run.id === own) {
			continue;
		}
		run.jobs.forEach(({ status }, i) => {
			const line = lines[i];
			if (line && status !== "completed") {
				add(line, status === "in_progress" ? 0.5 : 1);
			}
		});
		// Without any job the whole run waits for an older one of its workflow.
		if (run.id < own && run.jobs.length > 0 && !lines.some(Boolean)) {
			undecided.push(run);
		}
	}
	const take = ({ count, kind }: Ask): string[] =>
		Array.from({ length: count }, () => {
			const line = open[kind].reduce((best, next) =>
				(work.get(next) ?? 0) < (work.get(best) ?? 0) ? next : best
			);
			add(line, 1);
			return line;
		});
	for (const { file } of undecided.sort((a, b) => a.id - b.id)) {
		const other = asksFor(workflows.get(file) ?? "");
		if (other) {
			take(other);
		}
	}
	return take(ask);
}

/** A workflow file as it was at a commit; undefined when GitHub does not give it. */
async function workflowAt(
	file: string,
	commit: string
): Promise<string | undefined> {
	try {
		// `api` starts in the repository's actions/.
		const { content } = await api<{ content: string }>(
			`../contents/${FOLDER}/${file}?ref=${commit}`
		);
		return Buffer.from(content, "base64").toString();
	} catch (error) {
		console.error(`::warning::line of an older ${file} not known: ${error}`);
	}
}

/** The runs that have not ended of the workflows in these lines, with their jobs. */
async function openRuns(workflows: Map<string, string>): Promise<OpenRun[]> {
	// The lists by status show a new run seconds late: of two tests started together the
	// second did not see the first and took its line (#2980). The newest runs come without.
	const lists = await Promise.all(
		[...OPEN.map((status) => `status=${status}&`), ""].map((filter) =>
			api<{ workflow_runs: ListedRun[] }>(`runs?${filter}per_page=100`)
		)
	);
	// A run is in more than one list.
	const files = new Map(
		lists
			.flatMap((list) => list.workflow_runs)
			.filter(({ status }) => status !== "completed")
			.map(({ head_sha, id, path }) => [
				id,
				{ commit: head_sha, file: path.split("/").at(-1)?.split("@")[0] ?? "" },
			])
	);
	return Promise.all(
		[...files]
			.filter(([, { file }]) => inLines(workflows.get(file) ?? ""))
			.map(async ([id, { commit, file }]) => {
				const { jobs } = await api<{ jobs: TrialJob[] }>(
					`runs/${id}/jobs?per_page=100`
				);
				const workflow = isOlder(workflows.get(file) ?? "", jobs)
					? await workflowAt(file, commit)
					: undefined;
				return { file, id, jobs, workflow };
			})
	);
}

if (import.meta.main) {
	const { GITHUB_OUTPUT, GITHUB_RUN_ID, JOBS, LONG_TEST } = process.env;
	const own = Number(GITHUB_RUN_ID ?? 0);
	const count = Number(JOBS ?? 1);
	const kind: Kind = LONG_TEST === "true" ? "long" : "short";
	const workflows = new Map(
		readdirSync(FOLDER)
			.filter((file) => file.endsWith(".yml"))
			.map((file) => [file, readFileSync(`${FOLDER}/${file}`, "utf8")])
	);
	let lines: string[];
	try {
		const runs = await openRuns(workflows);
		for (const { file, id, jobs } of runs) {
			console.log(
				id,
				file,
				jobs.map((j) => `${j.name}: ${j.status}`).join("; ")
			);
		}
		lines = chooseServerLines({ count, kind, own }, runs, workflows);
	} catch (error) {
		console.error(`::warning::lines chosen by run number: ${error}`);
		lines = Array.from(
			{ length: count },
			(_, i) => LINES[kind][(own + i) % LINES[kind].length] as string
		);
	}
	const output = `lines=${JSON.stringify(lines)}`;
	console.log(output);
	if (GITHUB_OUTPUT) {
		appendFileSync(GITHUB_OUTPUT, `${output}\n`);
	}
}
