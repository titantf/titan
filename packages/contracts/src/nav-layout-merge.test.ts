import { describe, expect, test } from "bun:test";

import { NAV_LAYOUT_LIMITS, type NavLayout } from "./nav-layout";
import {
	arrangeSection,
	isDefaultLayout,
	mergeOrder,
	moveItem,
	setHidden,
	stepItem,
} from "./nav-layout-merge";
import { parseNavLayout } from "./nav-layout-schema";

const NOW = new Date("2026-12-15T10:00:00.000Z");
const DEFAULTS = ["chat", "forum", "events", "shop", "settings"];

const layout = (order: string[], hidden: string[] = []): NavLayout => ({
	sections: [{ hidden, id: "main", order }],
	updatedAt: NOW.toISOString(),
	version: 1,
});

describe("mergeOrder", () => {
	test("no saved order is the default order", () => {
		expect(mergeOrder(DEFAULTS)).toEqual(DEFAULTS);
		expect(mergeOrder(DEFAULTS, [])).toEqual(DEFAULTS);
	});

	test("the saved order wins", () => {
		const saved = ["shop", "chat", "settings", "events", "forum"];
		expect(mergeOrder(DEFAULTS, saved)).toEqual(saved);
	});

	test("an item added later goes in after the item it follows by default", () => {
		// "downloads" is new and sits after "shop" by default; the player had
		// moved shop to the top.
		const defaults = ["chat", "forum", "shop", "downloads", "settings"];
		expect(mergeOrder(defaults, ["shop", "chat", "forum", "settings"])).toEqual(
			["shop", "downloads", "chat", "forum", "settings"]
		);
	});

	test("a new first item goes before its default successor", () => {
		expect(mergeOrder(["home", "chat", "forum"], ["forum", "chat"])).toEqual([
			"forum",
			"home",
			"chat",
		]);
	});

	test("several new items keep their default order", () => {
		expect(mergeOrder(["a", "b", "c", "d"], ["d", "a"])).toEqual([
			"d",
			"a",
			"b",
			"c",
		]);
	});

	test("unknown saved ids are kept where they were", () => {
		expect(mergeOrder(["a", "b"], ["b", "zzz", "a"])).toEqual([
			"b",
			"zzz",
			"a",
		]);
	});

	test("a repeated saved id counts once", () => {
		expect(mergeOrder(["a", "b"], ["b", "b", "a"])).toEqual(["b", "a"]);
	});
});

describe("arrangeSection", () => {
	test("no layout shows every item in default order", () => {
		expect(arrangeSection(DEFAULTS, undefined)).toEqual({
			all: DEFAULTS,
			hidden: [],
			shown: DEFAULTS,
		});
	});

	test("hidden items leave the shown list; unknown ids never show", () => {
		const saved = layout(
			["forum", "zzz", "chat", "events", "shop", "settings"],
			["events", "zzz"]
		);
		const arranged = arrangeSection(DEFAULTS, saved.sections[0]);
		expect(arranged.all).toEqual([
			"forum",
			"chat",
			"events",
			"shop",
			"settings",
		]);
		expect(arranged.hidden).toEqual(["events"]);
		expect(arranged.shown).toEqual(["forum", "chat", "shop", "settings"]);
	});

	test("a locked item shows even when hidden", () => {
		const saved = layout([], ["settings", "forum"]);
		const arranged = arrangeSection(
			DEFAULTS,
			saved.sections[0],
			new Set(["settings", "forum"])
		);
		expect(arranged.hidden).toEqual([]);
		expect(arranged.shown).toEqual(DEFAULTS);
	});

	test("items the viewer can't see are left out by the caller", () => {
		const arranged = arrangeSection(
			["chat", "shop"],
			layout(["shop", "forum", "chat"]).sections[0]
		);
		expect(arranged.shown).toEqual(["shop", "chat"]);
	});
});

describe("edits", () => {
	test("move up and down step past neighbours, ends stay put", () => {
		const among = DEFAULTS;
		const up = stepItem(null, {
			among,
			defaults: DEFAULTS,
			id: "events",
			now: NOW,
			sectionId: "main",
			step: -1,
		});
		expect(up?.sections[0]?.order).toEqual([
			"chat",
			"events",
			"forum",
			"shop",
			"settings",
		]);
		expect(up?.updatedAt).toBe(NOW.toISOString());
		const top = stepItem(up, {
			among,
			defaults: DEFAULTS,
			id: "chat",
			sectionId: "main",
			step: -1,
		});
		expect(top).toBe(up);
		const down = stepItem(null, {
			among: ["chat", "shop"],
			defaults: DEFAULTS,
			id: "chat",
			sectionId: "main",
			step: 1,
		});
		// Among the shown items: chat goes after shop, past the hidden ones.
		expect(down?.sections[0]?.order).toEqual([
			"forum",
			"events",
			"shop",
			"chat",
			"settings",
		]);
	});

	test("a drag moves an item before or after another and keeps unknown ids", () => {
		const start = layout([
			"zzz",
			"chat",
			"forum",
			"events",
			"shop",
			"settings",
		]);
		const moved = moveItem(start, {
			defaults: DEFAULTS,
			id: "shop",
			now: NOW,
			place: "before",
			sectionId: "main",
			target: "chat",
		});
		expect(moved?.sections[0]?.order).toEqual([
			"zzz",
			"shop",
			"chat",
			"forum",
			"events",
			"settings",
		]);
		const after = moveItem(moved, {
			defaults: DEFAULTS,
			id: "zzz",
			place: "after",
			sectionId: "main",
			target: "settings",
		});
		expect(after?.sections[0]?.order.at(-1)).toBe("zzz");
	});

	test("moving onto itself changes nothing", () => {
		const start = layout(["chat"]);
		expect(
			moveItem(start, {
				defaults: DEFAULTS,
				id: "chat",
				place: "before",
				sectionId: "main",
				target: "chat",
			})
		).toBe(start);
	});

	test("hide and show; locked items can't be hidden", () => {
		const hidden = setHidden(null, {
			hidden: true,
			id: "shop",
			now: NOW,
			sectionId: "main",
		});
		expect(hidden?.sections).toEqual([
			{ hidden: ["shop"], id: "main", order: [] },
		]);
		expect(
			setHidden(hidden, { hidden: true, id: "shop", sectionId: "main" })
		).toBe(hidden);
		const shown = setHidden(hidden, {
			hidden: false,
			id: "shop",
			sectionId: "main",
		});
		expect(shown?.sections[0]?.hidden).toEqual([]);
		expect(
			setHidden(null, {
				hidden: true,
				id: "settings",
				locked: new Set(["settings"]),
				sectionId: "main",
			})
		).toBeNull();
	});

	test("edits leave other sections alone", () => {
		const start: NavLayout = {
			sections: [{ hidden: ["x"], id: "more", order: ["y", "x"] }],
			updatedAt: NOW.toISOString(),
			version: 1,
		};
		const next = setHidden(start, {
			hidden: true,
			id: "chat",
			sectionId: "main",
		});
		expect(next?.sections).toEqual([
			{ hidden: ["x"], id: "more", order: ["y", "x"] },
			{ hidden: ["chat"], id: "main", order: [] },
		]);
	});

	test("isDefaultLayout", () => {
		const sections = { main: DEFAULTS };
		expect(isDefaultLayout(null, sections)).toBe(true);
		expect(isDefaultLayout(layout(DEFAULTS), sections)).toBe(true);
		// A partial order that only names the default's own order is default.
		expect(isDefaultLayout(layout(["forum"]), sections)).toBe(true);
		expect(isDefaultLayout(layout(["forum", "chat"]), sections)).toBe(false);
		expect(isDefaultLayout(layout([], ["shop"]), sections)).toBe(false);
	});
});

describe("navLayoutSchema", () => {
	test("accepts a layout and rejects bad shapes", () => {
		expect(
			parseNavLayout(layout(["chat", "tf2/trading"], ["shop"]))
		).not.toBeNull();
		expect(parseNavLayout({ ...layout([]), version: 2 })).toBeNull();
		expect(parseNavLayout(layout(["chat", "chat"]))).toBeNull();
		expect(parseNavLayout(layout(["has space"]))).toBeNull();
		expect(parseNavLayout(layout(["-dash-first"]))).toBeNull();
		expect(parseNavLayout({ ...layout([]), extra: true })).toBeNull();
		expect(
			parseNavLayout({ ...layout([]), updatedAt: "yesterday" })
		).toBeNull();
		expect(parseNavLayout(null)).toBeNull();
	});

	test("enforces the size limits", () => {
		const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
		const max = NAV_LAYOUT_LIMITS.idsPerSection;
		expect(parseNavLayout(layout(ids(max)))).not.toBeNull();
		expect(parseNavLayout(layout(ids(max + 1)))).toBeNull();
		expect(parseNavLayout(layout([], ids(max + 1)))).toBeNull();
		const long = "a".repeat(NAV_LAYOUT_LIMITS.idLength);
		expect(parseNavLayout(layout([long]))).not.toBeNull();
		expect(parseNavLayout(layout([`${long}a`]))).toBeNull();
		const sections = (n: number) =>
			Array.from({ length: n }, (_, i) => ({
				hidden: [],
				id: `s${i}`,
				order: [],
			}));
		const many = (n: number) => ({ ...layout([]), sections: sections(n) });
		expect(parseNavLayout(many(NAV_LAYOUT_LIMITS.sections))).not.toBeNull();
		expect(parseNavLayout(many(NAV_LAYOUT_LIMITS.sections + 1))).toBeNull();
		expect(
			parseNavLayout({
				...layout([]),
				sections: [...sections(1), ...sections(1)],
			})
		).toBeNull();
	});
});
