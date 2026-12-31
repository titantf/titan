/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { isSearchShortcut } from "./shortcut";

const press = (key: string | undefined, more = {}) => ({
	altKey: false,
	code: "KeyK",
	ctrlKey: true,
	key,
	metaKey: false,
	shiftKey: false,
	...more,
});

describe("the search shortcut", () => {
	test("is Ctrl K and Cmd K, also with Caps Lock on", () => {
		expect(isSearchShortcut(press("k"))).toBe(true);
		expect(isSearchShortcut(press("K"))).toBe(true);
		expect(isSearchShortcut(press("k", { ctrlKey: false }))).toBe(false);
		expect(
			isSearchShortcut(press("k", { ctrlKey: false, metaKey: true }))
		).toBe(true);
	});

	test("works on a layout without Latin letters", () => {
		expect(isSearchShortcut(press("л"))).toBe(true);
		expect(isSearchShortcut(press("κ"))).toBe(true);
		expect(isSearchShortcut(press("л", { code: "KeyG" }))).toBe(false);
	});

	test("follows the letter, not the place, on a Latin layout", () => {
		// Dvorak: "t" sits where K is, and "k" where V is.
		expect(isSearchShortcut(press("t"))).toBe(false);
		expect(isSearchShortcut(press("k", { code: "KeyV" }))).toBe(true);
	});

	test("leaves Ctrl Shift K and AltGr K alone", () => {
		expect(isSearchShortcut(press("K", { shiftKey: true }))).toBe(false);
		expect(isSearchShortcut(press("k", { altKey: true }))).toBe(false);
	});

	test("a keydown without a key is not it, and does not throw", () => {
		expect(isSearchShortcut(press(undefined))).toBe(false);
	});
});
