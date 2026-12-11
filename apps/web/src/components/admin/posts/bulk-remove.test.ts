/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { bulkSummary, removeInTurn } from "./bulk-remove";

describe("removeInTurn", () => {
	test("runs one request at a time, in order, and goes on after a failure", async () => {
		const started: string[] = [];
		let running = 0;
		let overlap = false;
		const progress: [number, number][] = [];
		const result = await removeInTurn(
			["a", "b", "c", "d"],
			async (id) => {
				started.push(id);
				running += 1;
				overlap ||= running > 1;
				await new Promise((resolve) => setTimeout(resolve, 1));
				running -= 1;
				if (id === "b") {
					throw new Error("This is already removed.");
				}
			},
			(done, total) => progress.push([done, total])
		);
		expect(started).toEqual(["a", "b", "c", "d"]);
		expect(overlap).toBe(false);
		expect(result).toEqual({
			failures: ["This is already removed."],
			removed: 3,
		});
		expect(progress).toEqual([
			[1, 4],
			[2, 4],
			[3, 4],
			[4, 4],
		]);
	});

	test("nothing selected: nothing sent", async () => {
		let calls = 0;
		const result = await removeInTurn([], () => {
			calls += 1;
			return Promise.resolve();
		});
		expect(calls).toBe(0);
		expect(result).toEqual({ failures: [], removed: 0 });
	});
});

describe("bulkSummary", () => {
	test("all removed", () => {
		expect(bulkSummary({ failures: [], removed: 7 })).toBe("Removed 7");
	});

	test("some failed for one reason", () => {
		expect(
			bulkSummary({
				failures: ["The author has an equal or higher role"],
				removed: 7,
			})
		).toBe(
			"Removed 7, 1 could not be removed: The author has an equal or higher role"
		);
	});

	test("several reasons are counted, the most frequent first, without doubled full stops", () => {
		expect(
			bulkSummary({
				failures: [
					"This is already removed.",
					"The author has an equal or higher role",
					"This is already removed.",
				],
				removed: 5,
			})
		).toBe(
			"Removed 5, 3 could not be removed: This is already removed (2); The author has an equal or higher role"
		);
	});

	test("none removed", () => {
		expect(
			bulkSummary({ failures: ["This is already removed."], removed: 0 })
		).toBe("Could not be removed: This is already removed");
		const twice = ["Too many requests", "Too many requests"];
		expect(bulkSummary({ failures: twice, removed: 0 })).toBe(
			"None of the 2 could be removed: Too many requests"
		);
	});
});
