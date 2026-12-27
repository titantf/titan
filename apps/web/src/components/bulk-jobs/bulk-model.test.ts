/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { BulkJob } from "@hype/contracts/bulk-jobs";

import {
	bulkPercent,
	endedKinds,
	REEL_HOLD_MS,
	shownFrom,
	sumRewards,
	toastJobs,
} from "./bulk-model";

const START = Date.parse("2026-10-07T12:00:00.000Z");
const at = (ms: number) => new Date(START + ms).toISOString();

const job = (over: Partial<BulkJob>): BulkJob => ({
	auto: false,
	best: null,
	createdAt: at(0),
	done: 0,
	failed: [],
	finishedAt: null,
	id: "job",
	kind: "chests",
	label: null,
	play: null,
	reel: false,
	retrying: false,
	seen: false,
	status: "running",
	stopping: false,
	total: 100,
	...over,
});

const NOTHING = {
	firstSeen: new Map<string, number>(),
	held: new Set<string>(),
	now: START + 60_000,
};
const ids = (jobs: BulkJob[]) => jobs.map(({ id }) => id);

describe("bulk jobs in the toast (#1721)", () => {
	test("the bar counts what went through and what did not", () => {
		const failed = [{ code: "gone", count: 10, message: "Gone." }];
		expect(bulkPercent({ done: 40, failed, total: 100 })).toBe(50);
		expect(bulkPercent({ done: 0, failed: [], total: 0 })).toBe(0);
		expect(bulkPercent({ done: 120, failed: [], total: 100 })).toBe(100);
	});

	test("running jobs come first, then the newest", () => {
		const jobs = [
			job({ createdAt: at(3000), id: "new", status: "done" }),
			job({ createdAt: at(1000), id: "old", status: "stopped" }),
			job({ createdAt: at(0), id: "runs" }),
		];
		expect(ids(toastJobs(jobs, NOTHING).jobs)).toEqual(["runs", "new", "old"]);
	});

	test("seen results and what the page shows itself stay out", () => {
		const jobs = [
			job({ id: "seen", seen: true, status: "done" }),
			job({ id: "in-the-reel", status: "done" }),
			job({ id: "dial", kind: "safe", status: "done" }),
			job({ id: "shown", status: "done" }),
		];
		const held = new Set(["in-the-reel", "safe"]);
		expect(ids(toastJobs(jobs, { ...NOTHING, held }).jobs)).toEqual(["shown"]);
	});

	test("a few chests that open by themselves show with their result", () => {
		const auto = { auto: true, total: 2 } as const;
		const jobs = [
			job({ ...auto, id: "starts" }),
			job({ ...auto, done: 2, id: "opened", status: "done" }),
			job({ ...auto, id: "many", total: 500 }),
		];
		expect(ids(toastJobs(jobs, NOTHING).jobs).sort()).toEqual([
			"many",
			"opened",
		]);
	});

	test("another tab waits for the reel before it offers the result", () => {
		const reel = job({ id: "reel", reel: true, status: "done" });
		const early = toastJobs([reel], { ...NOTHING, now: START + 1000 });
		expect(early).toEqual({ jobs: [], nextAt: START + REEL_HOLD_MS });
		const later = toastJobs([reel], { ...NOTHING, now: START + REEL_HOLD_MS });
		expect(ids(later.jobs)).toEqual(["reel"]);
		expect(later.nextAt).toBeNull();
	});

	test("a clock that is behind does not hold a reel longer", () => {
		const hourBehind = START - 3_600_000;
		expect(shownFrom(job({ reel: true }), hourBehind)).toBe(
			hourBehind + REEL_HOLD_MS
		);
		expect(shownFrom(job({ reel: false }), hourBehind)).toBe(0);
	});
});

describe("jobs that ended", () => {
	test("a job that finished, or ran and left the list", () => {
		const before = [
			job({ id: "a" }),
			job({ id: "b", kind: "cards" }),
			job({ id: "c", kind: "contracts" }),
		];
		const now = [job({ id: "a", status: "done" }), job({ id: "c" })];
		expect(endedKinds(before, now)).toEqual(["chests", "cards"]);
	});

	test("a job that was done before it was first listed", () => {
		const done = job({ id: "a", status: "done" });
		expect(endedKinds([], [done])).toEqual(["chests"]);
		expect(endedKinds([done], [done])).toEqual([]);
	});

	test("the first answer of a page is not news", () => {
		expect(endedKinds(undefined, [job({ status: "done" })])).toEqual([]);
	});
});

test("rewards of many contracts are added up, item by item", () => {
	const item = { id: "hat", image: "", name: "Hat", quality: "Rare" };
	expect(
		sumRewards([
			{ amount: 500, kind: "credits" },
			{ amount: 1, item, kind: "item" },
			{ amount: 250, kind: "credits" },
			{ amount: 2, item, kind: "item" },
			{ amount: 1, item: { ...item, id: "boot", name: "Boot" }, kind: "item" },
		])
	).toEqual([
		{ amount: 750, kind: "credits" },
		{ amount: 3, item, kind: "item" },
		{ amount: 1, item: { ...item, id: "boot", name: "Boot" }, kind: "item" },
	]);
});
