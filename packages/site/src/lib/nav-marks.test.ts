/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { News, SectionNews } from "@hype/contracts/whats-new";

import { marksByHref, NO_MARK, sumMarks } from "./nav-marks";

const section = (
	id: SectionNews["id"],
	count: number,
	claim = false
): SectionNews => ({
	at: "2026-12-23T00:00:00.000Z",
	claim,
	count,
	id,
	ids: [],
});

const news: News = {
	off: [],
	sections: [section("daily", 2), section("contract-market", 3)],
};

const contracts = {
	children: [
		{ href: "/contracts/daily" },
		{ href: "/contracts/campaign" },
		{ href: "/contracts/bounties" },
	],
	href: "/contracts",
};

describe("sidebar marks", () => {
	test("a group's number is the sum of its pages", () => {
		const marks = marksByHref(news, 0);
		expect(sumMarks([contracts], marks)).toEqual({ claim: false, count: 5 });
		expect(sumMarks([{ href: "/contracts/daily" }], marks).count).toBe(2);
		expect(sumMarks([{ href: "/contracts/campaign" }], marks)).toEqual(NO_MARK);
	});

	test("new items count on Inventory, and in a sum over rows", () => {
		const marks = marksByHref(news, 4);
		expect(sumMarks([{ href: "/inventory" }], marks).count).toBe(4);
		expect(sumMarks([contracts, { href: "/inventory" }], marks).count).toBe(9);
	});

	test("something to claim in one page marks its group", () => {
		const marks = marksByHref(
			{ off: [], sections: [section("daily", 0, true)] },
			0
		);
		expect(sumMarks([contracts], marks)).toEqual({ claim: true, count: 0 });
	});

	test("a page listed twice counts once", () => {
		const marks = marksByHref(news, 0);
		const twice = [contracts, { href: "/contracts/daily" }];
		expect(sumMarks(twice, marks).count).toBe(5);
	});

	test("sections of one page add up on it", () => {
		const marks = marksByHref(
			{ off: [], sections: [section("offers", 2), section("sold", 1)] },
			0
		);
		expect(sumMarks([{ href: "/market/orders" }], marks).count).toBe(3);
	});

	test("without an answer nothing is marked", () => {
		expect(sumMarks([contracts], marksByHref(undefined, 0))).toEqual(NO_MARK);
	});
});
