import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { seenLocked, takeUnlocked } from "./lock-memory";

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
		expect(takeUnlocked("a")).toBe(false);
		seenLocked("a");
		seenLocked("a");
		seenLocked("b");
		expect(takeUnlocked("a")).toBe(true);
		expect(takeUnlocked("a")).toBe(false);
		expect(takeUnlocked("b")).toBe(true);
	});

	test("keeps the last 100", () => {
		for (let i = 0; i < 101; i += 1) {
			seenLocked(`c${i}`);
		}
		expect(takeUnlocked("c0")).toBe(false);
		expect(takeUnlocked("c1")).toBe(true);
		expect(takeUnlocked("c100")).toBe(true);
	});

	test("broken or blocked storage only costs the animation", () => {
		stored.set("titan-locked-contracts", "{not json");
		expect(takeUnlocked("a")).toBe(false);
		const blocked = () => {
			throw new Error("blocked");
		};
		useStorage({ getItem: blocked, setItem: blocked });
		seenLocked("a");
		expect(takeUnlocked("a")).toBe(false);
	});
});
