/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { NavLayout } from "./nav-layout";
import {
	arrangePlaces,
	hideInPlace,
	isDefaultPlaces,
	movePlace,
	type PlaceRules,
	placeOf,
} from "./nav-places";

const NOW = new Date("2026-12-23T10:00:00.000Z");
const rules: PlaceRules = {
	fits: (id, place) => !id.startsWith("menu.") || place === "main",
	places: {
		help: ["help", "support", "docs"],
		main: ["shop", "arcade", "plus"],
		menu: ["insights", "menu.help"],
	},
};
const of = (sections: NavLayout["sections"]): NavLayout => ({
	sections,
	updatedAt: "2026-12-01T00:00:00.000Z",
	version: 1,
});
const all = (layout: NavLayout | null) =>
	Object.fromEntries(
		Object.entries(arrangePlaces(layout, rules)).map(([k, v]) => [k, v.all])
	);
const move = (
	layout: NavLayout | null,
	id: string,
	place: string,
	after: string | null
) => movePlace(layout, rules, { after, id, now: NOW, place });

describe("movePlace", () => {
	test("within a place", () => {
		const next = move(null, "plus", "main", null);
		expect(all(next).main).toEqual(["plus", "shop", "arcade"]);
		expect(next?.updatedAt).toBe(NOW.toISOString());
	});

	test("from a submenu to the sidebar and back to where it was", () => {
		const out = move(null, "support", "main", "shop");
		expect(all(out)).toEqual({
			help: ["help", "docs"],
			main: ["shop", "support", "arcade", "plus"],
			menu: ["insights", "menu.help"],
		});
		expect(placeOf(out, rules, "support")).toBe("main");
		const back = move(out, "support", "help", "help");
		expect(all(back)).toEqual(all(null));
		expect(isDefaultPlaces(back, rules)).toBe(true);
	});

	test("a whole submenu goes to the sidebar, not into another submenu", () => {
		const out = move(null, "menu.help", "main", "plus");
		expect(all(out).main?.at(-1)).toBe("menu.help");
		expect(all(out).menu).toEqual(["insights"]);
		expect(move(null, "menu.help", "help", null)).toBeNull();
	});

	test("the hidden mark goes along", () => {
		const hidden = hideInPlace(null, rules, {
			hidden: true,
			id: "docs",
			now: NOW,
		});
		const out = move(hidden, "docs", "main", null);
		expect(arrangePlaces(out, rules)).toMatchObject({
			main: { hidden: ["docs"] },
		});
		expect(out?.sections.some((s) => s.id === "help")).toBe(false);
	});

	test("nothing to do gives the same layout back", () => {
		const layout = of([]);
		expect(move(layout, "arcade", "main", "shop")).toBe(layout);
		expect(move(layout, "arcade", "main", "arcade")).toBe(layout);
		expect(move(layout, "arcade", "main", "nope")).toBe(layout);
		expect(move(layout, "nope", "main", null)).toBe(layout);
		expect(move(layout, "arcade", "nowhere", null)).toBe(layout);
	});

	test("keeps what a newer client saved", () => {
		const layout = of([
			{ hidden: ["later"], id: "main", order: ["shop", "later", "arcade"] },
			{ hidden: [], id: "future", order: ["x"] },
		]);
		const next = move(layout, "insights", "main", "arcade");
		expect(next?.sections).toContainEqual({
			hidden: [],
			id: "future",
			order: ["x"],
		});
		const main = next?.sections.find((s) => s.id === "main");
		expect(main?.order).toEqual([
			"shop",
			"later",
			"arcade",
			"insights",
			"plus",
		]);
		expect(main?.hidden).toEqual(["later"]);
		expect(all(next).main).not.toContain("later");
	});
});

describe("arrangePlaces", () => {
	test("an item listed twice is in one place only", () => {
		const layout = of([
			{ hidden: [], id: "main", order: ["shop", "arcade", "plus"] },
			{ hidden: [], id: "help", order: ["shop", "help"] },
		]);
		expect(all(layout).main).toEqual(["arcade", "plus"]);
		expect(all(layout).help).toEqual(["shop", "help", "support", "docs"]);
	});

	test("a place an item does not fit is ignored", () => {
		const layout = of([{ hidden: [], id: "help", order: ["menu.help"] }]);
		expect(all(layout)).toEqual(all(null));
	});

	test("leaves out what the viewer may not see; a locked item shows", () => {
		const layout = of([{ hidden: ["shop", "plus"], id: "main", order: [] }]);
		const { main } = arrangePlaces(layout, rules, {
			locked: new Set(["shop"]),
			sees: (id) => id !== "arcade",
		});
		expect(main).toEqual({
			all: ["shop", "plus"],
			hidden: ["plus"],
			shown: ["shop"],
		});
	});
});

test("hideInPlace: not a locked item, and only once", () => {
	const locked = new Set(["shop"]);
	expect(
		hideInPlace(null, rules, { hidden: true, id: "shop", locked })
	).toBeNull();
	const once = hideInPlace(null, rules, { hidden: true, id: "help" });
	expect(isDefaultPlaces(once, rules)).toBe(false);
	expect(hideInPlace(once, rules, { hidden: true, id: "help" })).toBe(once);
	const shown = hideInPlace(once, rules, { hidden: false, id: "help" });
	expect(isDefaultPlaces(shown, rules)).toBe(true);
});
