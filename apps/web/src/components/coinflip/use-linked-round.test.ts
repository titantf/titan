/// <reference types="bun" />

// The round of a jackpot win's link far down the history: the list reads on
// until the round is there.
import { describe, expect, test } from "bun:test";

import {
	linkedRound,
	linkedRoundStep,
	MAX_ROUNDS_READ,
} from "./use-linked-round";

/** `count` rounds from `newest` down, as the history lists them. */
const from = (newest: number, count: number) =>
	Array.from({ length: count }, (_, at) => newest - at);

const pages = {
	hasNextPage: true,
	isError: false,
	isFetching: false,
	reloaded: false,
};

describe("the round an address names", () => {
	test("is read from the hash", () => {
		expect(linkedRound("#round-113")).toBe(113);
		for (const other of ["", "#round-", "#round-1a", "#comment-113"]) {
			expect(linkedRound(other), other).toBeNull();
		}
	});

	test("is shown as soon as it is in the list", () => {
		expect(linkedRoundStep(120, from(133, 20), pages)).toBe("show");
		expect(
			linkedRoundStep(120, from(133, 20), { ...pages, isFetching: true })
		).toBe("show");
	});

	test("is looked for on the next page, one page at a time", () => {
		expect(linkedRoundStep(113, from(133, 20), pages)).toBe("load");
		expect(
			linkedRoundStep(113, from(133, 20), { ...pages, isFetching: true })
		).toBe("wait");
		expect(linkedRoundStep(113, from(133, 40), pages)).toBe("show");
	});

	test("that is newer than the list reads the list again, once", () => {
		expect(linkedRoundStep(134, from(133, 20), pages)).toBe("reload");
		expect(
			linkedRoundStep(134, from(133, 20), { ...pages, reloaded: true })
		).toBe("stop");
	});

	test("a page that failed is not asked for again and again", () => {
		expect(
			linkedRoundStep(113, from(133, 20), { ...pages, isError: true })
		).toBe("wait");
	});

	test("the search ends at the last page, at a gap and at the limit", () => {
		expect(
			linkedRoundStep(1, from(133, 20), { ...pages, hasNextPage: false })
		).toBe("stop");
		expect(linkedRoundStep(131, [133, 132, 130], pages)).toBe("stop");
		expect(linkedRoundStep(1, from(9000, MAX_ROUNDS_READ), pages)).toBe("stop");
	});
});
