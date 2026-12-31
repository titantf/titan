/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	type DealerCard,
	fanPose,
	firstDeal,
	landedAfter,
	nextDeal,
	PILE,
	pileTilt,
} from "./card-moves";

const card = (
	id: string,
	zone: string,
	face: string | null = "As",
	pace?: number
): DealerCard => ({ face, id, pace, zone });

const times = (count: number) => Array.from({ length: count }, (_, at) => at);

describe("which cards move", () => {
	test("the first look lies there: nothing is dealt", () => {
		const deal = firstDeal([card("a", "one"), card("b", "two")]);
		expect(deal.delays.size).toBe(0);
		expect(deal.pile).toEqual([]);
		expect(landedAfter(deal)).toBe(0);
	});

	test("the same cards again are the same deal", () => {
		const deal = firstDeal([card("a", "one"), card("b", "two", null)]);
		expect(nextDeal(deal, [card("a", "one"), card("b", "two", null)])).toBe(
			deal
		);
	});

	test("only what is new, went to another zone or got a face moves", () => {
		const before = firstDeal([
			card("stays", "one"),
			card("splits", "one"),
			card("opens", "two", null),
		]);
		const after = nextDeal(before, [
			card("stays", "one"),
			card("splits", "three"),
			card("opens", "two", "Kd"),
			card("new", "one"),
		]);
		expect([...after.delays.keys()]).toEqual(["splits", "opens", "new"]);
	});

	test("they leave one after the other, a full table within a moment", () => {
		const two = nextDeal(firstDeal([]), [card("a", "one"), card("b", "one")]);
		expect(two.delays.get("a")).toBe(0);
		expect(two.delays.get("b")).toBeCloseTo(0.045);
		const many = nextDeal(
			firstDeal([]),
			times(40).map((at) => card(`${at}`, "one"))
		);
		expect(many.delays.get("39")).toBeCloseTo(0.6);
	});

	test("a card with a pace waits that long after the one before it", () => {
		const { delays } = nextDeal(firstDeal([]), [
			card("a", "one", "As", 0.4),
			card("b", "one", "As", 0.4),
			card("c", "one", "As", 0.4),
		]);
		expect(delays.get("a")).toBe(0);
		expect(delays.get("b")).toBeCloseTo(0.4);
		expect(delays.get("c")).toBeCloseTo(0.8);
	});

	test("what is gone goes to the pile first, and the pile stays small", () => {
		let deal = firstDeal(times(4).map((at) => card(`0-${at}`, "one")));
		for (const round of [1, 2, 3, 4]) {
			deal = nextDeal(
				deal,
				times(4).map((at) => card(`${round}-${at}`, "one"))
			);
		}
		expect([...deal.delays.keys()].slice(0, 5)).toEqual([
			"3-0",
			"3-1",
			"3-2",
			"3-3",
			"4-0",
		]);
		expect(deal.pile).toHaveLength(9);
		expect(deal.pile.at(-1)).toEqual({ face: "As", id: "3-3", zone: PILE });
	});

	test("a closed card stays closed on the pile", () => {
		const deal = nextDeal(firstDeal([card("a", "one", null)]), []);
		expect(deal.pile).toEqual([{ face: null, id: "a", zone: PILE }]);
	});

	test("a card is never on the pile and on the table", () => {
		const gone = nextDeal(firstDeal([card("a", "one")]), []);
		const back = nextDeal(gone, [card("a", "one")]);
		expect(back.pile).toEqual([]);
	});
});

describe("how a card lies", () => {
	test("a fan is even on both sides and never wide", () => {
		for (const count of [2, 3, 8, 12]) {
			const poses = times(count).map((at) => fanPose(at, count, 8));
			for (const [at, { drop, tilt }] of poses.entries()) {
				const other = poses[count - 1 - at];
				expect(Math.abs(tilt)).toBeLessThanOrEqual(6);
				expect(drop).toBeLessThanOrEqual(4);
				expect(tilt + (other?.tilt ?? 0)).toBeCloseTo(0);
			}
		}
	});

	test("one card and a row lie straight", () => {
		expect(fanPose(0, 1, 8)).toEqual({ drop: 0, tilt: 0 });
		expect(fanPose(2, 5, 0)).toEqual({ drop: 0, tilt: 0 });
	});

	test("a card keeps its angle on the pile", () => {
		expect(pileTilt("5-dealer-0")).toBe(pileTilt("5-dealer-0"));
		for (const at of times(30)) {
			expect(Math.abs(pileTilt(`5-board-${at}`))).toBeLessThan(9);
		}
	});
});
