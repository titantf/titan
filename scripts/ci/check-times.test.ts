import { describe, expect, test } from "bun:test";
import {
	type Ask,
	atShare,
	failedJobs,
	type Job,
	mainRows,
	ofMain,
	queryFor,
	type Run,
	readRuns,
	report,
	spanOf,
	timesOf,
	waits,
} from "./check-times";

const START = Date.parse("2027-01-02T10:00:00Z");
const NOW = START + 120 * 60_000;
/** The time so many minutes after the start of the run. */
const at = (minutes: number): string =>
	new Date(START + minutes * 60_000).toISOString();

const job = (
	name: string,
	from: number,
	to: number | null,
	result = "SUCCESS"
) =>
	({
		completedAt: to === null ? null : at(to),
		conclusion: to === null ? null : result,
		name,
		startedAt: at(from),
		status: to === null ? "IN_PROGRESS" : "COMPLETED",
	}) satisfies Job;

/** A job that waits in its line: GitHub gives the time it began to wait as its start. */
const pending = (name: string, from: number): Job => ({
	...job(name, from, null),
	status: "PENDING",
});

const run = (jobs: Job[], conclusion: string | null = "SUCCESS"): Run => ({
	checkSuite: {
		branch: { name: "main" },
		checkRuns: { nodes: jobs, totalCount: jobs.length },
		conclusion,
		status: conclusion ? "COMPLETED" : "PENDING",
	},
	createdAt: at(0),
	event: "push",
});

const LINT = job("Lint", 0, 2);

describe("the time span", () => {
	test("a whole day in UTC, the last 24 hours without one", () => {
		const day = spanOf("2027-01-01", NOW);
		expect(new Date(day.from).toISOString()).toBe("2027-01-01T00:00:00.000Z");
		expect(new Date(day.to).toISOString()).toBe("2027-01-02T00:00:00.000Z");
		expect(spanOf(undefined, NOW)).toEqual({ from: NOW - 86_400_000, to: NOW });
	});

	test("today ends now", () => {
		expect(spanOf("2027-01-02", NOW).to).toBe(NOW);
	});

	test("refuses what is not a day, or has not begun", () => {
		for (const day of ["yesterday", "2027-1-2", "2026-02-30", "2027-01-03"]) {
			expect(() => spanOf(day, NOW)).toThrow(day);
		}
	});
});

test("the middle and 90% of some numbers, nothing without numbers", () => {
	const numbers = [10, 2, 3, 4, 5, 6, 7, 8, 9, 1];
	expect(atShare(numbers, 0.5)).toBe(5);
	expect(atShare(numbers, 0.9)).toBe(9);
	expect(atShare([7], 0.9)).toBe(7);
	expect(atShare([], 0.5)).toBeUndefined();
});

describe("the times of a run", () => {
	test("Lint starts at once and is not the end of the wait", () => {
		const jobs = [
			LINT,
			job("Type check, side-4", 20, 24),
			job("Tests (1), side-12", 30, 37, "FAILURE"),
			job("Build, side-x", 2, 2, "SKIPPED"),
		];
		expect(timesOf(run(jobs, "FAILURE"), NOW)).toEqual({
			first: 20,
			last: 30,
			total: 37,
		});
	});

	test("reads the line of a test on a game server", () => {
		for (const name of [
			"law, line 1",
			"maps, line long",
			"a (b, line long-2)",
		]) {
			expect(timesOf(run([job(name, 5, 9)]), NOW).first).toBe(5);
		}
		expect(timesOf(run([job("line / Choose", 5, 9)]), NOW)).toEqual({});
	});

	test("a waiting job has not started, whatever start GitHub gives it", () => {
		const open = run([LINT, pending("Build, side-3", 2)], null);
		expect(timesOf(open, NOW)).toEqual({ waited: 120 });
		const started = run(
			[pending("Build, side-3", 2), job("Type check, side-4", 15, null)],
			null
		);
		expect(timesOf(started, NOW)).toEqual({ first: 15 });
	});

	test("cancelled in the line: it waited until then", () => {
		const jobs = [LINT, job("Build, side-3", 2, 50, "CANCELLED")];
		expect(timesOf(run(jobs, "CANCELLED"), NOW)).toEqual({ waited: 50 });
	});

	test("cancelled after a check started: a wait, but no end", () => {
		const jobs = [
			job("Type check, side-4", 10, 14),
			job("Build, side-3", 2, 16, "CANCELLED"),
		];
		expect(timesOf(run(jobs, "CANCELLED"), NOW)).toEqual({ first: 10 });
	});

	test("a second try hours later does not count", () => {
		const jobs = [
			job("Build, side-3", 90, 95),
			job("Build, side-3", 10, 15, "FAILURE"),
		];
		expect(timesOf(run(jobs), NOW)).toEqual({ first: 10, last: 10, total: 15 });
	});
});

test("one column: every run is in one of four groups", () => {
	const column = waits(
		[
			run([job("Build, side-3", 4, 9)]),
			run([job("Build, side-3", 12, 20)]),
			run([job("Build, side-3", 2, 50, "CANCELLED")], "CANCELLED"),
			run([pending("Build, side-3", 2)], null),
			run([LINT]),
		],
		NOW
	);
	expect(column).toEqual([
		5,
		2,
		1,
		1,
		1,
		"**4.0**",
		"12",
		"12",
		2,
		"4.0",
		"9.0",
		1,
	]);
});

describe("main", () => {
	const broken = job("Tests (0)", 1, 5, "FAILURE");
	const summary = job("CI OK", 6, 6, "FAILURE");

	test("only pushes to main, not a fork's branch of that name", () => {
		const push = run([]);
		expect(ofMain(push)).toBe(true);
		expect(ofMain({ ...push, event: "pull_request" })).toBe(false);
		expect(
			ofMain({ ...push, checkSuite: { ...push.checkSuite, branch: null } })
		).toBe(false);
	});

	test("CI OK is a reason only when no other job failed", () => {
		const red = [
			run([broken, summary], "FAILURE"),
			run([summary], "FAILURE"),
			run([summary], "FAILURE"),
		];
		expect(failedJobs(red)).toEqual([
			["only CI OK: bundle budget, docs or API lists, or a bot image", 2],
			["Tests (0)", 1],
		]);
	});

	test("the red share leaves out replaced, stopped and open runs", () => {
		const rows = new Map(
			mainRows([
				run([LINT]),
				run([LINT]),
				run([LINT]),
				run([broken, summary], "FAILURE"),
				run([], "CANCELLED"),
				run([job("Build", 1, 2, "CANCELLED")], "CANCELLED"),
				run([pending("Build", 1)], null),
			])
		);
		expect([...rows.values()]).toEqual([
			3,
			1,
			1,
			1,
			1,
			"**25%**",
			"Tests (0) (1)",
		]);
	});

	test("no share without a result", () => {
		expect(mainRows([]).map(([, value]) => value)).toEqual([
			0,
			0,
			0,
			0,
			0,
			"none",
			"none",
		]);
	});
});

describe("the report", () => {
	const span = { from: START, to: NOW };
	const old = { ...run([LINT]), createdAt: at(-1) };

	test("counts the runs of the span alone", () => {
		const runs = [run([job("Build, side-3", 4, 9)]), old];
		const text = report(
			span,
			["law.yml"],
			new Map([
				["try.yml", runs],
				["ci.yml", runs],
				["law.yml", []],
			])
		);
		expect(text).toContain("2027-01-02 10:00 to 2027-01-02 12:00 UTC");
		expect(text).toContain("| Runs | 1 | 0 |");
		expect(text).toContain("| Pushes to main (ci.yml) | 1 |");
		expect(text).not.toContain("Missing");
	});

	test("says what is missing and gives no number for it", () => {
		const text = report(
			span,
			["law.yml", "hulk.yml"],
			new Map([["law.yml", []]])
		);
		expect(text).toContain("no answer from GitHub: try.yml, ci.yml, hulk.yml.");
		expect(text).toContain("| Runs | not known | 0 |");
		expect(text).toContain("| Pushes to main (ci.yml) | not known |");
		expect(text).not.toContain("| Passed |");
	});
});

describe("reading the runs", () => {
	const page = (createdAt: string, endCursor: string | null) => ({
		runs: {
			nodes: [{ ...run([]), createdAt }],
			pageInfo: { endCursor, hasNextPage: endCursor !== null },
		},
	});
	const rateLimit = { cost: 2, remaining: 4000 };
	/** Gives these answers in turn and keeps the questions. */
	const answers = (...list: Awaited<ReturnType<Ask>>[]) => {
		const asked: string[] = [];
		const ask: Ask = (query) => {
			asked.push(query);
			return Promise.resolve(list[asked.length - 1] ?? {});
		};
		return { ask, asked };
	};
	const groups = [{ files: ["a.yml", "b.yml"], size: 20 }];

	test("asks for the next page only of the list that goes on in the span", async () => {
		const { ask, asked } = answers(
			{ data: { rateLimit, w0: page(at(5), "next"), w1: page(at(-5), "old") } },
			{ data: { rateLimit, w0: page(at(1), null) } }
		);
		const { points, read, requests } = await readRuns(
			ask,
			"o/r",
			groups,
			START
		);
		expect([points, requests, asked.length]).toEqual([4, 2, 2]);
		expect(read.get("a.yml")).toHaveLength(2);
		expect(read.get("b.yml")).toHaveLength(1);
		expect(asked[1]).toContain('after: "next"');
		expect(asked[1]).not.toContain("b.yml");
	});

	test("a list with a page that did not come is left out whole", async () => {
		const { ask } = answers(
			{ data: { rateLimit, w0: page(at(5), "next"), w1: null } },
			{}
		);
		const { read } = await readRuns(ask, "o/r", groups, START);
		expect([...read.keys()]).toEqual([]);
	});

	test("stops when the others need what is left of this hour", async () => {
		const low = { cost: 2, remaining: 999 };
		const { ask } = answers({
			data: { rateLimit: low, w0: page(at(5), "next") },
		});
		await expect(readRuns(ask, "o/r", groups, START)).rejects.toThrow("999");
	});

	test("one question holds several workflows", () => {
		const query = queryFor("o/r", [{ after: null, file: "law.yml" }], 20);
		expect(query).toContain("https://github.com/o/r/actions/workflows/law.yml");
		expect(query).toContain("runs(first: 20, orderBy");
	});
});
