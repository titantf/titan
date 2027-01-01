/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	arrivedSince,
	type ListLine,
	placeOf,
	sentSince,
	showsJump,
} from "./list-scroll";

const mine = (id: string): ListLine => ({ id, mine: true });
const theirs = (id: string): ListLine => ({ id, mine: false });

test("the place in a reversed list, where up is below zero", () => {
	expect(placeOf(0)).toBe("newest");
	expect(placeOf(-39)).toBe("newest");
	expect(placeOf(-40)).toBe("above");
	expect(placeOf(-200)).toBe("above");
	expect(placeOf(-201)).toBe("up");
	// Some browsers go a little past the end.
	expect(placeOf(3)).toBe("newest");
});

describe("an own message", () => {
	test("goes to the newest one", () => {
		expect(sentSince([mine("2"), theirs("1")], "1")).toBe(true);
	});

	test("also when an answer came in with it", () => {
		const lines = [theirs("3"), mine("2"), theirs("1")];
		expect(sentSince(lines, "1")).toBe(true);
	});

	test("does not go there twice, nor for an older one", () => {
		const lines = [theirs("3"), mine("2"), theirs("1")];
		expect(sentSince(lines, "3")).toBe(false);
		expect(sentSince(lines, "2")).toBe(false);
	});

	test("leaves the place alone for others, older pages and other chats", () => {
		expect(sentSince([theirs("2"), mine("1")], "1")).toBe(false);
		expect(sentSince([theirs("2"), mine("1"), mine("0")], "2")).toBe(false);
		expect(sentSince([mine("b"), mine("a")], "2")).toBe(false);
		expect(sentSince([mine("a")], undefined)).toBe(false);
	});
});

test("only messages of others count as new", () => {
	const lines = [theirs("4"), mine("3"), theirs("2"), theirs("1")];
	expect(arrivedSince(lines, "1")).toBe(2);
	expect(arrivedSince(lines, "3")).toBe(1);
	expect(arrivedSince(lines, "4")).toBe(0);
	expect(arrivedSince(lines, "gone")).toBe(0);
	expect(arrivedSince([], undefined)).toBe(0);
});

test("the way down shows well up, or for what waits below", () => {
	expect(showsJump("newest", 0)).toBe(false);
	expect(showsJump("newest", 2)).toBe(false);
	expect(showsJump("above", 0)).toBe(false);
	expect(showsJump("above", 1)).toBe(true);
	expect(showsJump("up", 0)).toBe(true);
});
