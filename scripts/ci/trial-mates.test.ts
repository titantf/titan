import { describe, expect, test } from "bun:test";
import { candidates, shuffled, waits } from "./trial-mates";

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
		expect(candidates(runs, 1, 6)).toEqual([
			{ base: A, blob: B, id: 1 },
			{ base: A, blob: B, id: 5 },
		]);
	});

	test("only while their job waits for its line", () => {
		const job = (name: string, status: string) => ({ name, status });
		expect(waits([job("Tests (1), side-4", "pending")], 1)).toBe(true);
		expect(waits([job("Tests (1), side-4", "queued")], 1)).toBe(false);
		expect(waits([job("Tests (1), side-4", "completed")], 1)).toBe(false);
		expect(waits([job("Tests (2), side-4", "pending")], 1)).toBe(false);
	});

	test("group 0 alone is a change without server code: other tests, not taken", () => {
		const zero = { name: "Tests (0), side-4", status: "pending" };
		expect(waits([zero], 0)).toBe(false);
		const one = { name: "Tests (1), side-5", status: "completed" };
		expect(waits([zero, one], 0)).toBe(true);
	});

	test("mixing loses none", () => {
		expect(shuffled([1, 2, 3], () => 0.99)).toEqual([3, 2, 1]);
		expect(shuffled([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
	});
});
