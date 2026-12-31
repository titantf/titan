/// <reference types="bun" />

import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { tierClimbed } from "./tier-memory";

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

const store = (value: Pick<Storage, "getItem" | "setItem">) =>
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value,
	});

beforeEach(() => {
	const kept = new Map<string, string>();
	store({
		getItem: (key) => kept.get(key) ?? null,
		setItem: (key, value) => {
			kept.set(key, value);
		},
	});
});

afterAll(() => {
	if (before) {
		Object.defineProperty(globalThis, "localStorage", before);
	} else {
		Reflect.deleteProperty(globalThis, "localStorage");
	}
});

const seen = (player: string, tier: number, slug = "winter") =>
	tierClimbed({ player, slug, tier });

describe("the tier a browser last saw", () => {
	test("a higher one is a climb, once", () => {
		expect(seen("a", 3)).toBe(false);
		expect(seen("a", 5)).toBe(true);
		expect(seen("a", 5)).toBe(false);
		expect(seen("a", 4)).toBe(false);
	});

	test("the tier of another player is no climb", () => {
		expect(seen("a", 3)).toBe(false);
		expect(seen("b", 40)).toBe(false);
		// And the first player's own climb still counts.
		expect(seen("a", 4)).toBe(true);
	});

	test("each pass has its own", () => {
		expect(seen("a", 3)).toBe(false);
		expect(seen("a", 9, "summer")).toBe(false);
	});

	test("without storage nothing is told", () => {
		const off = () => {
			throw new Error("off");
		};
		store({ getItem: off, setItem: off });
		expect(seen("a", 3)).toBe(false);
	});
});
