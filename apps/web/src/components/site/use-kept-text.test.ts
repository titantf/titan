import { afterAll, beforeEach, expect, test } from "bun:test";

import { startText } from "./use-kept-text";

const KEY = "titan:typed:/servers#servers";
const kept = new Map<string, string>();
const before = Object.getOwnPropertyDescriptor(globalThis, "window");

beforeEach(() => {
	kept.clear();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			sessionStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				removeItem: (key: string) => kept.delete(key),
			},
		},
		writable: true,
	});
});

afterAll(() => {
	if (before) {
		Object.defineProperty(globalThis, "window", before);
	} else {
		Reflect.deleteProperty(globalThis, "window");
	}
});

test("Back has what was typed", () => {
	kept.set(KEY, "power");
	expect(startText(KEY, true)).toBe("power");
	expect(startText(KEY, true)).toBe("power");
});

test("a fresh visit starts empty, and Back to it later is empty too", () => {
	kept.set(KEY, "power");
	expect(startText(KEY, false)).toBe("");
	expect(startText(KEY, true)).toBe("");
});
