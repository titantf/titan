import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { seenLocked, takeUnlocked } from "./lock-memory";

const KEY = "locked:a";
const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const stored = new Map<string, string>();

const useStorage = (value: Pick<Storage, "getItem" | "setItem">) =>
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value,
	});

beforeEach(() => {
	stored.clear();
	useStorage({
		getItem: (key) => stored.get(key) ?? null,
		setItem: (key, value) => {
			stored.set(key, value);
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

describe("lock memory", () => {
	test("a contract seen locked opens once", () => {
		expect(takeUnlocked(KEY, "a")).toBe(false);
		seenLocked(KEY, "a");
		seenLocked(KEY, "a");
		seenLocked(KEY, "b");
		expect(takeUnlocked(KEY, "a")).toBe(true);
		expect(takeUnlocked(KEY, "a")).toBe(false);
		expect(takeUnlocked(KEY, "b")).toBe(true);
	});

	test("what one player saw locked does not open for another", () => {
		seenLocked(KEY, "a");
		expect(takeUnlocked("locked:b", "a")).toBe(false);
		expect(takeUnlocked(KEY, "a")).toBe(true);
	});

	test("keeps the last 100", () => {
		for (let i = 0; i < 101; i += 1) {
			seenLocked(KEY, `c${i}`);
		}
		expect(takeUnlocked(KEY, "c0")).toBe(false);
		expect(takeUnlocked(KEY, "c1")).toBe(true);
		expect(takeUnlocked(KEY, "c100")).toBe(true);
	});

	test("broken or blocked storage only costs the animation", () => {
		stored.set(KEY, "{not json");
		expect(takeUnlocked(KEY, "a")).toBe(false);
		const blocked = () => {
			throw new Error("blocked");
		};
		useStorage({ getItem: blocked, setItem: blocked });
		seenLocked(KEY, "a");
		expect(takeUnlocked(KEY, "a")).toBe(false);
	});
});
