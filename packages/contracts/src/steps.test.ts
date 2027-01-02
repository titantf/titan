/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	countSegments,
	foldSegments,
	levelsAt,
	type Part,
	partSegments,
	percentOf,
	SEGMENTS_MAX,
	segmentState,
	stopWords,
	tierSegments,
} from "./steps";

const part = (id: string, have: number, need: number): Part => ({
	count: { have, need },
	done: have >= need,
	id,
});

test("a percent reads 100 only when all of it is there", () => {
	expect(percentOf(3120, 5000)).toBe(62);
	expect(percentOf(4999, 5000)).toBe(99);
	expect(percentOf(9000, 5000)).toBe(100);
	expect(percentOf(1, 0)).toBe(0);
});

describe("several things to do", () => {
	test("nothing done: the first one is up next, the rest wait", () => {
		expect(partSegments([part("a", 0, 5), part("b", 0, 60)])).toEqual([
			{ done: false, id: "a", share: 0 },
			{ done: false, id: "b", share: null },
		]);
	});

	test("each open one with progress shows its own, where it stands", () => {
		const parts = [part("a", 0, 5), part("b", 15, 60), part("c", 3, 3)];
		expect(partSegments(parts)).toEqual([
			{ done: false, id: "a", share: null },
			{ done: false, id: "b", share: 0.25 },
			{ done: true, id: "c", share: null },
		]);
	});

	test("one without a count is only done or not", () => {
		const parts = [
			{ count: null, done: true, id: "a" },
			{ count: null, done: false, id: "b" },
		];
		expect(partSegments(parts).map((s) => s.share)).toEqual([null, 0]);
	});

	test("all done: nothing counts any more", () => {
		const all = partSegments([part("a", 5, 5), part("b", 9, 3)]);
		expect(all.every((s) => s.done && s.share === null)).toBe(true);
	});
});

describe("one count", () => {
	const done = (have: number, need: number) =>
		countSegments(have, need)?.filter((s) => s.done).length;

	test("a small one has a segment for each unit", () => {
		const jobs = countSegments(3, SEGMENTS_MAX);
		expect(jobs).toHaveLength(SEGMENTS_MAX);
		expect(jobs?.map((s) => s.share).slice(2, 5)).toEqual([null, 0, null]);
		expect(done(3, SEGMENTS_MAX)).toBe(3);
	});

	test("never more or less than there are", () => {
		expect(done(-2, 5)).toBe(0);
		expect(done(12, 5)).toBe(5);
	});

	test("a large one, or one that is no whole number, is one smooth bar", () => {
		expect(countSegments(30, 60)).toBeNull();
		expect(countSegments(1, SEGMENTS_MAX + 1)).toBeNull();
		expect(countSegments(1, 2.5)).toBeNull();
		expect(countSegments(0, 0)).toBeNull();
	});
});

describe("tiers of a pass", () => {
	const states = (tier: number, share: number | null) =>
		tierSegments(tier, 4, share).map(segmentState);

	test("the one reached is the current one, until all are", () => {
		expect(states(2, 0.5)).toEqual(["done", "current", "next", "next"]);
		expect(states(0, 0)).toEqual(["current", "next", "next", "next"]);
		expect(states(4, 1)).toEqual(["done", "done", "done", "done"]);
		expect(states(2, null)).toEqual(["done", "done", "next", "next"]);
	});

	test("with little room: those around the current one, and the last", () => {
		const fold = (tier: number) => {
			const { before, gap, shown } = foldSegments(
				tierSegments(tier, 50, 0.5),
				5
			);
			return [before, shown.map(({ mark }) => mark), gap];
		};
		expect(fold(0)).toEqual([false, [1, 2, 3, 4, 50], true]);
		expect(fold(12)).toEqual([true, [11, 12, 13, 14, 50], true]);
		expect(fold(48)).toEqual([true, [46, 47, 48, 49, 50], false]);
		expect(fold(50)).toEqual([true, [46, 47, 48, 49, 50], false]);
		const few = tierSegments(1, 4, 0);
		expect(foldSegments(few, 5)).toEqual({
			before: false,
			gap: false,
			shown: few,
		});
	});
});

describe("levels reached at an amount", () => {
	const at = (have: number) => {
		const { lead, levels } = levelsAt([10, 25, 50], have);
		return [lead, ...levels.map(({ share, state }) => [state, share])];
	};

	test("the line fills from zero to each level", () => {
		expect(at(5)).toEqual([0.5, ["next", 0], ["next", 0], ["next", 0]]);
		expect(at(20)).toEqual([1, ["current", 2 / 3], ["next", 0], ["next", 0]]);
		expect(at(99)).toEqual([1, ["done", 1], ["done", 1], ["done", 1]]);
	});
});

test("a stage in words", () => {
	const done = { reached: false, state: "done" } as const;
	expect(stopWords("Tier", 12, 50, done)).toBe("Tier 12 of 50, done");
	const here = { reached: true, state: "current" } as const;
	expect(stopWords("Stage", 2, 5, here)).toBe(
		"Stage 2 of 5, done, you are here"
	);
});
