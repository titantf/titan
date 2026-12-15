/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { NavLayout } from "./nav-layout";
import {
	dropIndex,
	isDefaultLayout,
	moveBy,
	moveTo,
	newerLayout,
	parseNavLayout,
	resolveOrder,
	sectionItems,
	setHidden,
	visibleItems,
} from "./nav-layout";

const ITEMS = [
	"home",
	"content",
	"custom",
	"servers",
	"chat",
	"account",
	"settings",
];
const MAIN = { id: "main", items: ITEMS };
const NOW = new Date("2026-12-15T10:00:00.000Z");

const layout = (order: string[], hidden: string[] = []): NavLayout => ({
	sections: [{ hidden, id: "main", order }],
	updatedAt: "2026-12-01T00:00:00.000Z",
	version: 1,
});

const orderOf = (l: NavLayout | null) =>
	l?.sections.find((s) => s.id === "main")?.order;

describe("parseNavLayout", () => {
	test("accepts a layout and drops duplicate ids", () => {
		const parsed = parseNavLayout({
			extra: true,
			sections: [{ hidden: [], id: "main", order: ["chat", "chat", "home"] }],
			updatedAt: "2026-12-01T00:00:00.000Z",
			version: 1,
		});
		expect(parsed?.sections[0]?.order).toEqual(["chat", "home"]);
	});

	test("refuses anything else", () => {
		const ok = layout(["home"]);
		expect(parseNavLayout(null)).toBeNull();
		expect(parseNavLayout("x")).toBeNull();
		expect(parseNavLayout({ ...ok, version: 2 })).toBeNull();
		expect(parseNavLayout({ ...ok, updatedAt: "yesterday" })).toBeNull();
		expect(parseNavLayout(layout([""]))).toBeNull();
		expect(parseNavLayout(layout(["x".repeat(65)]))).toBeNull();
		expect(
			parseNavLayout(layout(Array.from({ length: 65 }, (_, i) => `p${i}`)))
		).toBeNull();
		expect(
			parseNavLayout({
				...ok,
				sections: Array.from({ length: 17 }, () => ok.sections[0]),
			})
		).toBeNull();
		expect(
			parseNavLayout({ ...ok, sections: [{ id: "main", order: [1] }] })
		).toBeNull();
	});
});

describe("resolveOrder", () => {
	test("no saved order is the default", () => {
		expect(resolveOrder(ITEMS, undefined)).toEqual(ITEMS);
	});

	test("a new item lands after its default predecessor", () => {
		// Saved before HUD existed: HUD goes after Custom, where it ships.
		const defaults = ["content", "custom", "hud", "servers"];
		expect(resolveOrder(defaults, ["servers", "custom", "content"])).toEqual([
			"servers",
			"custom",
			"hud",
			"content",
		]);
	});

	test("a new first item lands before its successor", () => {
		// Saved before Home existed: Home goes in front of Content.
		expect(
			resolveOrder(["home", "content", "servers"], ["servers", "content"])
		).toEqual(["servers", "home", "content"]);
	});

	test("ids this build doesn't know are skipped", () => {
		expect(resolveOrder(["a", "b"], ["future", "b", "a"])).toEqual(["b", "a"]);
	});
});

describe("Customise edits", () => {
	test("moveTo reorders and keeps unknown ids where they were", () => {
		const start = layout(["future", "settings", "home", "content"]);
		const next = moveTo(start, MAIN, "content", 0, NOW);
		expect(orderOf(next)).toEqual([
			"future",
			"content",
			"settings",
			"home",
			"custom",
			"servers",
			"chat",
			"account",
		]);
		expect(next.updatedAt).toBe(NOW.toISOString());
		expect(visibleItems(MAIN, next, "home")[0]).toBe("content");
	});

	test("moveBy steps past hidden items and stops at the ends", () => {
		const start = layout(ITEMS, ["custom"]);
		const down = moveBy(start, MAIN, "content", 1, "home", NOW);
		expect(visibleItems(MAIN, down, "home").slice(0, 3)).toEqual([
			"home",
			"servers",
			"content",
		]);
		expect(moveBy(start, MAIN, "home", -1, "home", NOW)).toBe(start);
		expect(moveBy(start, MAIN, "settings", 1, "home", NOW)).toBe(start);
		const up = moveBy(null, MAIN, "content", -1, "home", NOW);
		expect(visibleItems(MAIN, up, "home").slice(0, 2)).toEqual([
			"content",
			"home",
		]);
	});

	test("setHidden hides and shows, never Settings or the current page", () => {
		const hidden = setHidden(null, MAIN, "chat", true, "home", NOW);
		expect(visibleItems(MAIN, hidden, "home")).not.toContain("chat");
		expect(
			visibleItems(
				MAIN,
				setHidden(hidden, MAIN, "chat", false, "home", NOW),
				"home"
			)
		).toContain("chat");
		const settings = setHidden(null, MAIN, "settings", true, "home", NOW);
		expect(visibleItems(MAIN, settings, "home")).toContain("settings");
		const current = setHidden(null, MAIN, "servers", true, "servers", NOW);
		expect(visibleItems(MAIN, current, "servers")).toContain("servers");
	});

	test("a hidden page shows while it is on screen, and is marked locked", () => {
		const start = layout(ITEMS, ["chat"]);
		expect(visibleItems(MAIN, start, "home")).not.toContain("chat");
		expect(visibleItems(MAIN, start, "chat")).toContain("chat");
		const chat = sectionItems(MAIN, start, "chat").find((i) => i.id === "chat");
		expect(chat).toEqual({ hidden: false, id: "chat", locked: true });
	});
});

describe("isDefaultLayout", () => {
	test("tells a changed layout from the default", () => {
		expect(isDefaultLayout(null, [MAIN])).toBe(true);
		expect(isDefaultLayout(layout(ITEMS), [MAIN])).toBe(true);
		expect(
			isDefaultLayout(layout(["future", ...ITEMS], ["future"]), [MAIN])
		).toBe(true);
		expect(isDefaultLayout(layout(["content", "home"]), [MAIN])).toBe(false);
		expect(isDefaultLayout(layout(ITEMS, ["chat"]), [MAIN])).toBe(false);
	});
});

describe("newerLayout", () => {
	const at = (updatedAt: string) => ({ ...layout(ITEMS), updatedAt });
	test("the copy saved last wins; a missing copy loses", () => {
		expect(newerLayout(null, null)).toBe("same");
		expect(newerLayout(at("2026-12-01T00:00:00Z"), null)).toBe("local");
		expect(newerLayout(null, at("2026-12-01T00:00:00Z"))).toBe("remote");
		expect(
			newerLayout(at("2026-12-02T00:00:00Z"), at("2026-12-01T00:00:00Z"))
		).toBe("local");
		expect(
			newerLayout(at("2026-12-01T00:00:00Z"), at("2026-12-02T00:00:00Z"))
		).toBe("remote");
		expect(
			newerLayout(at("2026-12-01T00:00:00Z"), at("2026-12-01T00:00:00.000Z"))
		).toBe("same");
	});
});

test("dropIndex: first, between and last among the other rows", () => {
	const middles = [20, 64, 108];
	expect(dropIndex(middles, 5)).toBe(0);
	expect(dropIndex(middles, 70)).toBe(2);
	expect(dropIndex(middles, 500)).toBe(3);
	expect(dropIndex([], 10)).toBe(0);
});
