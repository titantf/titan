/// <reference types="bun" />
// A blocked tile takes no tap; its action is a button of its own (#1525).
import { describe, expect, test } from "bun:test";
import { weaponWear } from "@hype/contracts/weapon-wear";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import type { PickerItem } from "./model";
import { PickerGrid } from "./picker-grid";

const LONG_NAME_CLASS = /<span class="([^"]*)">Mini Hat: Hat of Undeniable/g;

const item = (id: string, blocked: string | null): PickerItem => ({
	blocked,
	id,
	image: "",
	name: "Party Hat",
	quality: "Rare",
});

const render = (items: PickerItem[]) =>
	renderWithSwitches(
		<PickerGrid
			blockedAction={({ id }) => <button type="button">Free {id}</button>}
			items={items}
			onToggle={() => undefined}
			picked={new Set()}
		/>,
		null
	);

test("an Unusual copy has the border and its effect's name (#1724)", () => {
	const unusual = { id: 13, name: "Burning Flames" };
	const html = render([{ ...item("three", null), unusual }]);
	expect(html).toContain('data-unusual=""');
	expect(html).toContain(">Burning Flames</span>");
	expect(render([item("four", null)])).not.toContain("data-unusual");
});

test("a long name is whole: a tap picks, so nothing else can show it", () => {
	const name = "Mini Hat: Hat of Undeniable Wealth and Respect";
	const html = render([{ ...item("nine", null), name }]);
	const said = [...html.matchAll(LONG_NAME_CLASS)].at(-1)?.[1];
	expect(said).toContain("wrap-anywhere");
	expect(said).not.toContain("line-clamp");
});

test("a weapon that wears has the durability bar, a wrapped one never (#1898)", () => {
	const wear = weaponWear({ durability: 212, source: "robot" });
	const weapon = { ...item("five", null), wear };
	expect(render([weapon])).toContain(
		'aria-valuetext="Field-Tested, 212 of 400"'
	);
	const wrap = { at: "2026-12-20T00:00:00.000Z", by: null, self: false };
	expect(render([{ ...weapon, wrap }])).not.toContain('role="meter"');
	expect(render([item("six", null)])).not.toContain('role="meter"');
});

test("a broken weapon is cracked in a picker too (#1599)", () => {
	const wear = weaponWear({ durability: 0, source: "robot" });
	const html = render([{ ...item("seven", null), wear }]);
	expect(html).toContain("data-broken");
	expect(html).toContain(">Broken</span>");
	expect(html).toContain("grayscale");
	expect(html).not.toContain('role="meter"');
	expect(render([item("eight", null)])).not.toContain("data-broken");
});

describe("picking several copies of one item", () => {
	const html = renderWithSwitches(
		<PickerGrid
			items={[item("one", null), item("two", null)]}
			onToggle={() => undefined}
			picked={new Set(["one"])}
			steps={{ countOf: () => 3, onTakeOne: () => undefined }}
		/>,
		null
	);

	test("a picked tile has a button beside it that takes one out", () => {
		expect(html.split("Take out one Party Hat, 3 picked")).toHaveLength(2);
		expect(html.indexOf("Take out one")).toBeGreaterThan(
			html.indexOf("</button>")
		);
	});

	test("a tap adds, so no tile is a switch", () => {
		expect(html).not.toContain("aria-pressed");
	});
});

describe("the action of a blocked item", () => {
	test("sits after the tile, never inside it", () => {
		const html = render([item("one", "Worn in a loadout.")]);
		const action = html.indexOf("Free one");
		expect(action).toBeGreaterThan(html.indexOf("</button>"));
		expect(html).toContain('aria-disabled="true"');
	});

	test("an item that can be picked has none", () => {
		expect(render([item("two", null)])).not.toContain("Free two");
	});
});
