import { describe, expect, test } from "bun:test";
import { basesFor, candidates, isRed, shuffled, waits } from "./trial-mates";

const A = "a".repeat(40);
const B = "b".repeat(40);
const created_at = "2027-01-03T00:00:00Z";
const run = (id: number, rest: string, status = "pending") => ({
	created_at,
	display_title: `Try ${A}:${B} | ${rest}`,
	id,
	status,
});

describe("the trials that could be tested together", () => {
	test("open ones that ask for the group, never the run itself", () => {
		const runs = [
			run(1, "types tests lint | [0,1,2]"),
			run(2, "types lint | [0,1,2]"),
			run(3, "tests | [0, 2]"),
			run(4, "tests | [1]", "completed"),
			run(5, "tests | [1]", "in_progress"),
			run(6, "tests | [1]"),
			{ ...run(7, ""), display_title: "Try a change" },
			{ ...run(8, ""), display_title: `Try ${A}:x | tests | [1]` },
			{ ...run(9, "tests | [1]"), created_at: "2027-01-02T08:00:00Z" },
		];
		expect(candidates(runs, "tests-1", 6)).toEqual([
			{ base: A, blob: B, id: 1 },
			{ base: A, blob: B, id: 5 },
		]);
	});

	test("the type check and the build too, whatever groups the trial asks for", () => {
		const runs = [
			run(1, "types tests lint | [0]"),
			run(2, "types build | []"),
			run(3, "tests | [0]"),
			{ ...run(4, "types build | []"), created_at: "2027-01-02T10:00:00Z" },
		];
		const ids = (part: string) =>
			candidates(runs, part, 9).map((trial) => trial.id);
		expect(ids("types")).toEqual([1, 2]);
		expect(ids("build")).toEqual([2]);
	});

	test("the game plugins, of trials that started after they were shared", () => {
		const runs = [
			run(1, "lint plugins | []"),
			run(2, "lint auto | auto"),
			run(3, "types tests | [0]"),
			{ ...run(4, "plugins | []"), created_at: "2027-01-02T13:00:00Z" },
		];
		expect(candidates(runs, "plugins", 9).map((t) => t.id)).toEqual([1, 2]);
		const job = { name: "Game plugins, side-6", status: "pending" };
		expect(waits([job], "plugins")).toBe(true);
		expect(waits([{ ...job, status: "queued" }], "plugins")).toBe(false);
		expect(waits([job], "types")).toBe(false);
	});

	test("one that chose its parts or groups itself may have any of them", () => {
		const runs = [
			run(1, "lint auto | auto"),
			run(2, "tests | auto"),
			run(3, "lint auto | [2]"),
			run(4, "lint | auto"),
		];
		const ids = (part: string) =>
			candidates(runs, part, 9).map((trial) => trial.id);
		expect(ids("tests-1")).toEqual([1, 2]);
		expect(ids("tests-2")).toEqual([1, 2, 3]);
		expect(ids("build")).toEqual([1, 3]);
	});

	test("only while their job waits for its line", () => {
		const job = (name: string, status: string) => ({ name, status });
		const tests = (name: string, status: string) =>
			waits([job(name, status)], "tests-1");
		expect(tests("Tests (1), side-4", "pending")).toBe(true);
		expect(tests("Tests (1), side-4", "queued")).toBe(false);
		expect(tests("Tests (1), side-4", "completed")).toBe(false);
		expect(tests("Tests (2), side-4", "pending")).toBe(false);
		const both = [
			job("Type check, side-4", "pending"),
			job("Build, side-3", "in_progress"),
		];
		expect(waits(both, "types")).toBe(true);
		expect(waits(both, "build")).toBe(false);
	});

	test("group 0 alone is a change without server code: only with its own kind", () => {
		const zero = { name: "Tests (0), side-4", status: "pending" };
		expect(waits([zero], "tests-0")).toBe(false);
		expect(waits([zero], "tests-0", true)).toBe(true);
		const one = { name: "Tests (1), side-5", status: "completed" };
		expect(waits([zero, one], "tests-0")).toBe(true);
		expect(waits([zero, one], "tests-0", true)).toBe(false);
	});

	test("not one that already has a red job", () => {
		const job = (conclusion: string | null) => ({
			conclusion,
			name: "Lint",
			status: "completed",
		});
		expect(isRed([job("success"), job(null)])).toBe(false);
		expect(isRed([job("success"), job("failure")])).toBe(true);
	});

	test("on the newest base first, never on one older than its own", () => {
		const ages: Record<string, number> = { a: 1, b: 2, c: 3, d: 4 };
		const age = (base: string) => ages[base] ?? 0;
		expect(basesFor("b", ["b", "a", "d", "c"], age)).toEqual(["d", "c", "b"]);
		expect(basesFor("d", ["d", "a"], age)).toEqual(["d"]);
	});

	test("mixing loses none", () => {
		expect(shuffled([1, 2, 3], () => 0.99)).toEqual([3, 2, 1]);
		expect(shuffled([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
	});
});
