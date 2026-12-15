/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { CopyIcon } from "lucide-react";

import type {
	MenuEntry,
	MenuTarget,
	PageActions,
	TextActions,
} from "./context-menu";
import {
	edgeIndex,
	elementEntries,
	globalEntries,
	isAction,
	placeMenu,
	separator,
	stepIndex,
	textEntries,
	tidyEntries,
} from "./context-menu";

const noop = () => undefined;
const row = (id: string, disabled = false): MenuEntry => ({
	disabled,
	icon: CopyIcon,
	id,
	label: id,
	run: noop,
});

const ids = (entries: readonly MenuEntry[]) =>
	entries.map((e) => (isAction(e) ? e.id : "---"));

const TEXT: TextActions = {
	copy: noop,
	copyImage: noop,
	copyLink: noop,
	cut: noop,
	openLink: noop,
	paste: noop,
	selectAll: noop,
};

const PAGE: PageActions = {
	back: noop,
	canGoBack: true,
	canGoForward: false,
	forward: noop,
	reload: noop,
};

const nothing: MenuTarget = {
	editable: null,
	image: null,
	link: null,
	selection: "",
};

describe("tidyEntries", () => {
	test("drops separators at the ends and doubled ones", () => {
		const entries = [
			separator("a"),
			row("one"),
			separator("b"),
			separator("c"),
			row("two"),
			separator("d"),
		];
		expect(ids(tidyEntries(entries))).toEqual(["one", "---", "two"]);
		expect(tidyEntries([separator("x")])).toEqual([]);
	});
});

describe("stepIndex", () => {
	const entries = [row("a"), separator("s"), row("b", true), row("c")];
	test("moves down and up, skipping separators and disabled rows, wrapping", () => {
		expect(stepIndex(entries, -1, 1)).toBe(0);
		expect(stepIndex(entries, 0, 1)).toBe(3);
		expect(stepIndex(entries, 3, 1)).toBe(0);
		expect(stepIndex(entries, 0, -1)).toBe(3);
		expect(stepIndex(entries, -1, -1)).toBe(3);
	});
	test("nothing to pick", () => {
		expect(stepIndex([], -1, 1)).toBe(-1);
		expect(stepIndex([row("x", true), separator("s")], -1, 1)).toBe(-1);
		expect(edgeIndex(entries, false)).toBe(0);
		expect(edgeIndex(entries, true)).toBe(3);
	});
});

describe("placeMenu", () => {
	const view = { height: 800, width: 1280 };
	const menu = { height: 200, width: 220 };
	test("right of and below the pointer when it fits", () => {
		expect(placeMenu({ x: 100, y: 100 }, menu, view)).toEqual({
			left: 100,
			top: 100,
		});
	});
	test("flips left and up near the right and bottom edges", () => {
		expect(placeMenu({ x: 1200, y: 750 }, menu, view)).toEqual({
			left: 980,
			top: 550,
		});
	});
	test("clamps inside the window when it fits neither way", () => {
		const small = { height: 150, width: 150 };
		expect(placeMenu({ x: 100, y: 100 }, menu, small)).toEqual({
			left: 8,
			top: 8,
		});
		expect(
			placeMenu({ x: 0, y: 0 }, { height: 900, width: 220 }, view)
		).toEqual({
			left: 0,
			top: 8,
		});
	});
});

describe("textEntries", () => {
	test("nothing under the pointer gives no rows", () => {
		expect(textEntries(nothing, TEXT)).toEqual([]);
	});

	test("an input with a selection: Cut, Copy, Paste, Select all", () => {
		const target = {
			...nothing,
			editable: { hasSelection: true, hasText: true, readOnly: false },
		};
		expect(ids(textEntries(target, TEXT))).toEqual([
			"cut",
			"copy",
			"paste",
			"---",
			"select-all",
		]);
	});

	test("an empty input: Paste only; read-only: no Cut or Paste", () => {
		const empty = {
			...nothing,
			editable: { hasSelection: false, hasText: false, readOnly: false },
		};
		expect(ids(textEntries(empty, TEXT))).toEqual(["paste"]);
		const readOnly = {
			...nothing,
			editable: { hasSelection: true, hasText: true, readOnly: true },
		};
		expect(ids(textEntries(readOnly, TEXT))).toEqual([
			"copy",
			"---",
			"select-all",
		]);
	});

	test("selected page text: Copy and Select all, with shortcuts", () => {
		const entries = textEntries({ ...nothing, selection: "hi" }, TEXT);
		expect(ids(entries)).toEqual(["copy", "---", "select-all"]);
		const [copy] = entries;
		expect(copy && isAction(copy) ? copy.keys : null).toEqual({
			ctrl: true,
			key: "C",
		});
	});

	test("links and images", () => {
		const target = {
			...nothing,
			image: "https://media.titan.tf/a.webp",
			link: "https://titan.tf",
		};
		expect(ids(textEntries(target, TEXT))).toEqual([
			"open-link",
			"copy-link",
			"---",
			"copy-image",
		]);
	});
});

describe("globalEntries", () => {
	test("Back, Forward, Reload; Back and Forward follow history", () => {
		const entries = globalEntries(nothing, TEXT, PAGE);
		expect(ids(entries)).toEqual(["back", "forward", "reload"]);
		const [, forward] = entries;
		expect(forward && isAction(forward) && forward.disabled).toBe(true);
	});

	test("text rows first, Inspect last when given", () => {
		const entries = globalEntries({ ...nothing, selection: "x" }, TEXT, {
			...PAGE,
			inspect: noop,
		});
		expect(ids(entries)).toEqual([
			"copy",
			"---",
			"select-all",
			"---",
			"back",
			"forward",
			"reload",
			"---",
			"inspect",
		]);
	});
});

describe("elementEntries", () => {
	test("own rows, then the text rows", () => {
		expect(ids(elementEntries([row("connect")], nothing, TEXT))).toEqual([
			"connect",
		]);
		expect(
			ids(
				elementEntries([row("connect")], { ...nothing, selection: "x" }, TEXT)
			)
		).toEqual(["connect", "---", "copy", "---", "select-all"]);
	});
});
