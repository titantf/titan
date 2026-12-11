import { describe, expect, test } from "bun:test";
import { nearsEnd } from "./scroll-area";

const entry = (top: number, isIntersecting = true) => ({
	boundingClientRect: { top },
	isIntersecting,
});

describe("nearsEnd", () => {
	test("loads while the end of the list is below the reader", () => {
		expect(nearsEnd(entry(900))).toBe(true);
		expect(nearsEnd(entry(2000))).toBe(true);
	});

	test("loads when the end of the list sits at the top edge", () => {
		expect(nearsEnd(entry(64), 64)).toBe(true);
	});

	test("does not load for a reader already past the list", () => {
		expect(nearsEnd(entry(-315))).toBe(false);
		expect(nearsEnd(entry(10), 64)).toBe(false);
	});

	test("does not load while the end is out of range", () => {
		expect(nearsEnd(entry(5000, false))).toBe(false);
	});
});
