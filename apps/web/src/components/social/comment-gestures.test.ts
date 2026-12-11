import { describe, expect, test } from "bun:test";
import {
	SWIPE_MAX,
	SWIPE_REPLY,
	swipeAxis,
	swipeOffset,
} from "./comment-gestures";

describe("swipeOffset", () => {
	test("a move to the left or none leaves the comment still", () => {
		expect(swipeOffset(-30)).toBe(0);
		expect(swipeOffset(0)).toBe(0);
	});

	test("follows the finger up to the most it slides", () => {
		expect(swipeOffset(SWIPE_REPLY)).toBe(SWIPE_REPLY);
		expect(swipeOffset(SWIPE_MAX)).toBe(SWIPE_MAX);
	});

	test("past the most it slides, it only gives a little", () => {
		expect(swipeOffset(SWIPE_MAX + 100)).toBe(SWIPE_MAX + 15);
	});
});

describe("swipeAxis", () => {
	test("waits until the finger has moved a little", () => {
		expect(swipeAxis(5, 3)).toBeNull();
	});

	test("a clear move right is a swipe", () => {
		expect(swipeAxis(30, 10)).toBe("x");
	});

	test("a slanted or leftward move is left to scrolling", () => {
		expect(swipeAxis(20, 20)).toBe("y");
		expect(swipeAxis(-30, 0)).toBe("y");
		expect(swipeAxis(0, 30)).toBe("y");
	});
});
