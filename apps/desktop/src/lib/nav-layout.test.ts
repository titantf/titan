/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { NavLayout } from "@hype/contracts/nav-layout";

import { parseNavLayout, parseSavedNav, settleNav } from "./nav-layout";

const ITEMS = ["home", "content", "custom", "servers", "chat"];

const layout = (order: string[], hidden: string[] = []): NavLayout => ({
	sections: [{ hidden, id: "main", order }],
	updatedAt: "2026-12-01T00:00:00.000Z",
	version: 1,
});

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
				sections: Array.from({ length: 65 }, () => ok.sections[0]),
			})
		).toBeNull();
		expect(
			parseNavLayout({ ...ok, sections: [{ id: "main", order: [1] }] })
		).toBeNull();
	});
});

describe("parseSavedNav", () => {
	const ok = layout(ITEMS);
	test("keeps the owner; an older launcher's copy has none", () => {
		expect(parseSavedNav({ ...ok, owner: "u1" })).toEqual({
			layout: ok,
			owner: "u1",
		});
		expect(parseSavedNav(ok)).toEqual({ layout: ok, owner: null });
		expect(parseSavedNav({ ...ok, owner: null })?.owner).toBeNull();
		expect(parseSavedNav({ ...ok, owner: 7 })?.owner).toBeNull();
	});

	test("refuses what isn't a layout", () => {
		expect(parseSavedNav(null)).toBeNull();
		expect(parseSavedNav({ owner: "u1" })).toBeNull();
	});
});

describe("settleNav", () => {
	const at = (day: string): NavLayout => ({
		...layout(ITEMS),
		updatedAt: `2026-12-${day}T00:00:00.000Z`,
	});
	const saved = (owner: string | null = "u1") => ({ layout: at("02"), owner });

	test("the copy saved last wins", () => {
		expect(settleNav(saved(), at("01"), "u1")).toBe("push");
		expect(settleNav(saved(), at("03"), "u1")).toBe("take");
		expect(settleNav(saved(), at("02"), "u1")).toBe("keep");
		expect(settleNav(saved(), null, "u1")).toBe("push");
	});

	test("a layout made signed out goes to the account you sign in to", () => {
		expect(settleNav(saved(null), null, "u1")).toBe("push");
		expect(settleNav(saved(null), at("01"), "u1")).toBe("push");
		expect(settleNav(saved(null), at("03"), "u1")).toBe("take");
	});

	test("another account's layout never goes to this one", () => {
		expect(settleNav(saved("u2"), null, "u1")).toBe("take");
		expect(settleNav(saved("u2"), at("01"), "u1")).toBe("take");
	});

	test("nothing on this PC yet", () => {
		expect(settleNav(null, at("01"), "u1")).toBe("take");
		expect(settleNav(null, null, "u1")).toBe("keep");
	});
});
