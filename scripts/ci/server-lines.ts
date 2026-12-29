// The lines of a test on a real game server: `lines=["3"]`, one per job, for
// `game-server-tests-<n>` (list in ci.yml). With a fixed line per workflow a push waited
// 26 minutes behind two others while the line next to it stood empty (#2980). A job gets
// the line with the fewest jobs in it; a long measurement one of the two long lines, for
// one had waits of 6 hours while the other was empty. Workflows with a fixed line count
// too: theirs is read from their file, that of the others from the end of the job's name
// ("..., line 3").
// Used by .github/workflows/server-lines.yml.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";

import { api, type TrialJob } from "./trial-lines";

export const LINES = {
	long: ["long", "long-2"],
	short: ["1", "2", "3", "4"],
};
type Kind = keyof typeof LINES;

const FOLDER = ".github/workflows";
const CHOOSES = "uses: ./.github/workflows/server-lines.yml";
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
 * The lines for the jobs of run `own`. A push starts several tests at once, which do
 * not see each other's choice yet: all give the older runs their lines first, by number.
 */
export function chooseServerLines(
	{ own, ...ask }: Ask & { own: number },
	runs: OpenRun[],
	workflows: Map<string, string>
): string[] {
	const work = new Map<string, number>();
	const add = (line: string, share: number) =>
		work.set(line, (work.get(line) ?? 0) + share);
	const undecided: OpenRun[] = [];
	for (const run of runs) {
		const workflow = workflows.get(run.file) ?? "";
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
			const line = LINES[kind].reduce((best, next) =>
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

/** The runs that have not ended of the workflows in these lines, with their jobs. */
async function openRuns(workflows: Map<string, string>): Promise<OpenRun[]> {
	const lists = await Promise.all(
		OPEN.map((status) =>
			api<{ workflow_runs: { id: number; path: string }[] }>(
				`runs?status=${status}&per_page=100`
			)
		)
	);
	// A run that starts between two answers is in both lists.
	const files = new Map(
		lists
			.flatMap((list) => list.workflow_runs)
			.map(({ id, path }) => [id, path.split("/").at(-1)?.split("@")[0] ?? ""])
	);
	return Promise.all(
		[...files]
			.filter(([, file]) => inLines(workflows.get(file) ?? ""))
			.map(async ([id, file]) => ({
				file,
				id,
				jobs: (await api<{ jobs: TrialJob[] }>(`runs/${id}/jobs?per_page=100`))
					.jobs,
			}))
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
