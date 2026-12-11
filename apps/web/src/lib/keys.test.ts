/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { KeyDownLike } from "./keys";
import { isComposing, isSubmitEnter, isTagEnd } from "./keys";

/** A React keydown: `isComposing` only on the native event. */
const react = (
	key: string,
	{ composing = false, keyCode = key === "Enter" ? 13 : 0 } = {}
): KeyDownLike => ({ key, keyCode, nativeEvent: { isComposing: composing } });

/** A DOM keydown, as an addEventListener handler gets it. */
const dom = (key: string, composing: boolean, keyCode = 13): KeyDownLike => ({
	isComposing: composing,
	key,
	keyCode,
});

const ENTER = react("Enter");
/** Chrome and Firefox: the Enter that picks IME text, mid-composition. */
const IME_ENTER = react("Enter", { composing: true, keyCode: 229 });
/** Safari: the confirming Enter comes after compositionend, keyCode 229. */
const SAFARI_IME_ENTER = react("Enter", { keyCode: 229 });

describe("isComposing", () => {
	test("reads React's native event and a DOM event alike", () => {
		expect(isComposing(react("a", { composing: true }))).toBe(true);
		expect(isComposing(dom("a", true, 65))).toBe(true);
		expect(isComposing(react("a", { keyCode: 65 }))).toBe(false);
		expect(isComposing(dom("a", false, 65))).toBe(false);
	});

	test("keyCode 229 counts as composing even with the flag off", () => {
		expect(isComposing(SAFARI_IME_ENTER)).toBe(true);
		expect(isComposing(dom("Enter", false, 229))).toBe(true);
	});
});

describe("isSubmitEnter", () => {
	test("plain Enter submits", () => {
		expect(isSubmitEnter(ENTER)).toBe(true);
		expect(isSubmitEnter(dom("Enter", false))).toBe(true);
	});

	test("Enter that confirms IME text does not", () => {
		expect(isSubmitEnter(IME_ENTER)).toBe(false);
		expect(isSubmitEnter(SAFARI_IME_ENTER)).toBe(false);
		expect(isSubmitEnter(dom("Enter", true))).toBe(false);
	});

	test("other keys never do", () => {
		expect(isSubmitEnter(react("a", { keyCode: 65 }))).toBe(false);
		expect(isSubmitEnter(react(","))).toBe(false);
	});
});

describe("isTagEnd", () => {
	test("Enter and a comma end a tag", () => {
		expect(isTagEnd(ENTER)).toBe(true);
		expect(isTagEnd(react(",", { keyCode: 188 }))).toBe(true);
	});

	test("not while an IME is composing", () => {
		expect(isTagEnd(IME_ENTER)).toBe(false);
		expect(isTagEnd(SAFARI_IME_ENTER)).toBe(false);
		expect(isTagEnd(react(",", { composing: true, keyCode: 229 }))).toBe(false);
	});

	test("other keys do not", () => {
		expect(isTagEnd(react("Backspace", { keyCode: 8 }))).toBe(false);
	});
});

const SRC = join(import.meta.dir, "..");
const TS_FILE = /\.tsx?$/u;
const TEST_FILE = /\.test\.tsx?$/u;
const RAW_ENTER = /\.key\s*===\s*"Enter"/u;

/**
 * Raw Enter checks that are not a text field sending on Enter: the helpers
 * themselves, a hold button's key press, the post photo ring's open key
 * (Enter or Space on the focused ring, like a button), and search boxes that only stop
 * Enter from submitting the form around them (they never send anything).
 */
const RAW_ENTER_ALLOWED = new Set([
	"lib/keys.ts",
	"components/core/micro/hold-button.tsx",
	"components/social/photo-ring.tsx",
	"components/market/posts/inventory-picker.tsx",
	"components/market/posts/item-search.tsx",
	"components/supply/admin/item-picker.tsx",
]);

const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TS_FILE.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
};

describe("Enter handlers in apps/web", () => {
	test("send or commit through isSubmitEnter / isTagEnd, never a raw check", () => {
		const raw = walk(SRC)
			.filter((path) => RAW_ENTER.test(readFileSync(path, "utf8")))
			.map((path) => relative(SRC, path).replaceAll("\\", "/"))
			.filter((path) => !RAW_ENTER_ALLOWED.has(path));
		expect(raw).toEqual([]);
	});

	test("the five fields that send on Enter use the IME-safe checks", () => {
		const users = {
			"components/chat/composer.tsx": "isSubmitEnter(event) && !event.shiftKey",
			"components/events/event-tags-input.tsx": "isTagEnd(e)",
			"components/market/browse/market-filters.tsx": "isSubmitEnter(event)",
			"components/secret-santa/chat-thread.tsx":
				"isSubmitEnter(e) && !e.shiftKey",
			"components/workshop/client.tsx": "isTagEnd(e)",
		};
		for (const [path, check] of Object.entries(users)) {
			expect(readFileSync(join(SRC, path), "utf8")).toContain(check);
		}
	});
});
