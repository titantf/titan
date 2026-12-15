/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	countLabel,
	formatDuration,
	maxTicketPurchase,
	padCode,
} from "./format";

describe("countLabel", () => {
	test("singular for exactly one (no 'You tried 1 codes')", () => {
		expect(countLabel(1, "code", "codes")).toBe("1 code");
	});

	test("plural otherwise, with grouping", () => {
		expect(countLabel(0, "code", "codes")).toBe("0 codes");
		expect(countLabel(2, "attempt", "attempts")).toBe("2 attempts");
		expect(countLabel(9999, "code", "codes")).toBe("9,999 codes");
		expect(countLabel(10_000, "code", "codes")).toBe("10K codes");
	});
});

describe("existing formatters", () => {
	test("padCode / formatDuration", () => {
		expect(padCode(7)).toBe("0007");
		expect(formatDuration(93_784)).toBe("1d 2h 3m 4s");
	});
});

describe("maxTicketPurchase", () => {
	test("pre-fills the whole balance under the per-purchase cap", () => {
		expect(maxTicketPurchase(250, 10_000)).toBe(250);
	});

	test("caps a large balance at maxBatch (the API rejects more)", () => {
		expect(maxTicketPurchase(25_000, 10_000)).toBe(10_000);
	});

	test("never negative or fractional", () => {
		expect(maxTicketPurchase(-3, 10_000)).toBe(0);
		expect(maxTicketPurchase(12.7, 10_000)).toBe(12);
	});
});
