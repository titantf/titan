/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";

import { ariaKeys, keysLabel, matchesKeys, runKeys } from "./menu-keys";

const press = (key: string, mods: Partial<KeyboardEvent> = {}) => ({
	altKey: false,
	ctrlKey: false,
	key,
	metaKey: false,
	shiftKey: false,
	...mods,
});
const COPY = { ctrl: true, key: "C" };
const UP = { alt: true, key: "ArrowUp" };
const DELETE = { key: "Delete" };

describe("keysLabel and ariaKeys", () => {
	test("Windows and Linux", () => {
		expect(keysLabel(COPY, false)).toBe("Ctrl C");
		expect(keysLabel(UP, false)).toBe("Alt ↑");
		expect(keysLabel(DELETE, false)).toBe("Del");
		expect(ariaKeys(COPY, false)).toBe("Control+C");
		expect(ariaKeys(UP, false)).toBe("Alt+ArrowUp");
	});
	test("macOS", () => {
		expect(keysLabel(COPY, true)).toBe("⌘C");
		expect(keysLabel(UP, true)).toBe("⌥↑");
		expect(keysLabel(DELETE, true)).toBe("⌫");
		expect(ariaKeys(COPY, true)).toBe("Meta+C");
		expect(ariaKeys(DELETE, true)).toBe("Backspace");
	});
});

describe("matchesKeys", () => {
	test("only with exactly its modifiers", () => {
		expect(matchesKeys(COPY, press("c", { ctrlKey: true }), false)).toBe(true);
		expect(matchesKeys(COPY, press("c"), false)).toBe(false);
		expect(
			matchesKeys(COPY, press("C", { ctrlKey: true, shiftKey: true }), false)
		).toBe(false);
		expect(
			matchesKeys({ key: "F" }, press("f", { ctrlKey: true }), false)
		).toBe(false);
	});
	test("⌘ and ⌫ on macOS", () => {
		expect(matchesKeys(COPY, press("c", { metaKey: true }), true)).toBe(true);
		expect(matchesKeys(COPY, press("c", { ctrlKey: true }), true)).toBe(false);
		expect(matchesKeys(DELETE, press("Backspace"), true)).toBe(true);
		expect(matchesKeys(DELETE, press("Backspace"), false)).toBe(false);
	});
});

test("runKeys runs the matching row, never a greyed one", () => {
	const run = mock(() => undefined);
	const up = press("ArrowUp", { altKey: true });
	expect(runKeys([{ keys: COPY, run }, {}], up, false)).toBe(false);
	expect(runKeys([{ disabled: true, keys: UP, run }], up, false)).toBe(false);
	expect(run).not.toHaveBeenCalled();
	expect(runKeys([{}, { keys: UP, run }], up, false)).toBe(true);
	expect(run).toHaveBeenCalledTimes(1);
});
