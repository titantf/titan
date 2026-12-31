/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { BulkDrop, BulkJob } from "@hype/contracts/bulk-jobs";

import {
	bulkNote,
	bulkTitle,
	levelLine,
	missedLines,
	stillRunning,
} from "./bulk-words";

const hat: BulkDrop = {
	bonus: false,
	count: 1,
	item: {
		description: "",
		function: "",
		image: "",
		itemId: "hat",
		legacyId: null,
		limited: false,
		name: "Team Captain",
		price: 0,
		quality: "Fabled",
		sale: 0,
		type: "hat",
	},
	key: "hat",
	level: null,
	unusual: null,
};

const job = (over: Partial<BulkJob>): BulkJob => ({
	auto: false,
	best: null,
	createdAt: "2026-10-07T12:00:00.000Z",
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
	total: 7000,
	...over,
});

describe("the words of a bulk job (#1721)", () => {
	test("eggs hatch (#1997)", () => {
		const eggs = { kind: "eggs", total: 250 } as const;
		expect(bulkTitle(job({ ...eggs, done: 40 }))).toBe(
			"Hatching eggs, 40 of 250"
		);
		expect(bulkTitle(job({ ...eggs, done: 250, status: "done" }))).toBe(
			"Hatched 250 eggs"
		);
		expect(bulkTitle(job({ ...eggs, done: 1, status: "done", total: 1 }))).toBe(
			"Hatched 1 egg"
		);
	});

	test("pets eat and go on sale (#4585)", () => {
		const feed = { kind: "feed", total: 12 } as const;
		expect(bulkTitle(job({ ...feed, done: 3 }))).toBe("Feeding pets, 3 of 12");
		expect(bulkTitle(job({ ...feed, done: 11, status: "done" }))).toBe(
			"Fed 11 of 12 pets"
		);
		expect(
			bulkTitle(job({ done: 2, kind: "sell", status: "done", total: 2 }))
		).toBe("Put up for sale 2 pets");
	});

	test("the title counts while it runs and sums up after", () => {
		expect(bulkTitle(job({ done: 2400 }))).toBe(
			"Opening chests, 2,400 of 7,000"
		);
		expect(bulkTitle(job({ done: 6990, status: "done" }))).toBe(
			"Opened 6,990 of 7,000 chests"
		);
		expect(bulkTitle(job({ done: 7000, status: "done" }))).toBe(
			"Opened 7,000 chests"
		);
		expect(
			bulkTitle(job({ done: 1, kind: "contracts", status: "done", total: 1 }))
		).toBe("Claimed 1 contract");
	});

	test("one that ran by itself (#2281) says so", () => {
		const auto = { auto: true, status: "done", total: 12 } as const;
		expect(bulkTitle(job({ ...auto, done: 12 }))).toBe(
			"Opened 12 chests for you"
		);
		expect(bulkTitle(job({ ...auto, done: 1, kind: "eggs", total: 1 }))).toBe(
			"Hatched 1 egg for you"
		);
		expect(bulkTitle(job({ ...auto, done: 4, status: "running" }))).toBe(
			"Opening chests, 4 of 12"
		);
		// The setting was turned off halfway.
		const off = { ...auto, status: "stopped" } as const;
		expect(missedLines(job({ ...off, done: 10 }))).toEqual([
			"2 chests were not opened. They are still in your inventory.",
		]);
		expect(missedLines(job({ ...off, done: 11 }))).toEqual([
			"1 chest was not opened. It is still in your inventory.",
		]);
	});

	test("the second line tells trouble first, then the best item", () => {
		expect(bulkNote(job({}))).toBeNull();
		expect(bulkNote(job({ best: hat }))).toBe(
			"Best so far: Fabled Team Captain"
		);
		expect(bulkNote(job({ best: hat, retrying: true }))).toBe(
			"The last group did not go through. Trying again."
		);
		expect(bulkNote(job({ best: hat, retrying: true, stopping: true }))).toBe(
			"Stopping after this group."
		);
		expect(
			bulkNote(job({ best: hat, status: "stopped", stopping: true }))
		).toBe("Best: Fabled Team Captain");
	});

	test("what did not open is counted per reason", () => {
		const failed = [
			{ code: "in_trade", count: 9, message: "It is in a trade." },
			{ code: "empty", count: 1, message: "It is empty." },
		];
		expect(missedLines(job({ done: 6990, failed, status: "done" }))).toEqual([
			"9 chests could not be opened: It is in a trade.",
			"1 chest could not be opened: It is empty.",
		]);
	});

	test("chests nobody got to are told apart from failed ones", () => {
		expect(missedLines(job({ done: 5000 }))).toEqual([]);
		expect(
			missedLines(job({ done: 5000, status: "stopped", stopping: true }))
		).toEqual(["2,000 chests were not opened because you pressed Stop."]);
		expect(missedLines(job({ done: 6999, status: "stopped" }))).toEqual([
			"1 chest was not opened: there was nothing left to work on.",
		]);
	});

	test("after trouble on our side the rest can be tried again", () => {
		const failed = [
			{ code: "BULK_FAULT", count: 4, message: "Something went wrong." },
		];
		expect(missedLines(job({ done: 2400, failed, status: "stopped" }))).toEqual(
			[
				"4 chests could not be opened: Something went wrong.",
				"4,596 chests were not opened. You can try again.",
			]
		);
	});

	test("an Auto slot names its skipped copies, so they are not counted", () => {
		const failed = [
			{ code: "AUTO_SLOT_TRADE", count: 1, message: "It is in a trade." },
		];
		const slotted = job({ done: 3, failed, kind: "collection", total: 5 });
		expect(bulkTitle(slotted)).toBe("Slotting items, 3 of 5");
		expect(
			missedLines({ ...slotted, status: "stopped", stopping: true })
		).toEqual(["1 item was not slotted because you pressed Stop."]);
	});

	test("items taken out of the collection book (#1821)", () => {
		const failed = [
			{ code: "NOT_IN_BOOK", count: 1, message: "It is not in your book." },
		];
		const out = job({ done: 2, failed, kind: "takeout", total: 3 });
		expect(bulkTitle(out)).toBe("Taking items out, 2 of 3");
		expect(bulkTitle({ ...out, status: "done" })).toBe(
			"Taken out 2 of 3 items"
		);
		expect(missedLines({ ...out, status: "done" })).toEqual([
			"1 item could not be taken out: It is not in your book.",
		]);
	});

	test("the highest level a job reached", () => {
		expect(levelLine({ levelUps: [41, 42] })).toBe("You reached level 42.");
		expect(levelLine({ levelUps: [] })).toBeNull();
		expect(levelLine(null)).toBeNull();
	});

	test("a second press while one runs", () => {
		expect(stillRunning("cards")).toBe(
			"Crafting card sets is still going on. Try again when it is done."
		);
	});
});
