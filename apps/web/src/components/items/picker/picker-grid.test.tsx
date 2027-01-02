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

test("a sound item plays beside its tile, without picking it (#7062)", () => {
	const html = render([{ ...item("ten", null), type: "Say Sound" }]);
	const play = html.indexOf('aria-label="Play Party Hat"');
	expect(play).toBeGreaterThan(html.indexOf("</button>"));
	expect(render([item("eleven", null)])).not.toContain("Play Party Hat");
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

describe("pets to pick from (#6861)", () => {
	const petItem = (id: string, attack: number): PickerItem => ({
		...item(id, null),
		pet: {
			born: "2026-12-01T00:00:00.000Z",
			colour: "",
			effect: "",
			gender: "female",
			generation: 1,
			grownAt: null,
			hunger: "fed",
			level: 4,
			litters: 0,
			mood: "playful",
			name: "",
			parents: [],
			perks: [],
			rarity: "Rare",
			restsUntil: null,
			size: 100,
			skin: 0,
			species: 1,
			speciesName: "Seal",
			stats: { attack, defence: 48, health: 52 },
			title: "",
		},
	});
	const grid = (items: PickerItem[], all = items) =>
		renderWithSwitches(
			<PickerGrid
				all={all}
				items={items}
				onToggle={() => undefined}
				picked={new Set(["strong"])}
			/>,
			null
		);
	const strong = petItem("strong", 90);
	const weak = petItem("weak", 60);

	test("have bars, against the pet that is picked", () => {
		const html = grid([strong, weak]);
		expect(html).toContain("Attack 90 of ");
		expect(html.split("30 less than the best you picked")).toHaveLength(3);
		expect(html).toContain("the line on each bar");
	});

	test("are compared with a picked one a search hides", () => {
		expect(grid([weak], [strong, weak])).toContain(
			"30 less than the best you picked"
		);
	});

	test("an item that is no pet has no bars", () => {
		const html = grid([strong, item("hat", null)]);
		expect(html.split('data-slot="pet-stat-bars"')).toHaveLength(2);
		expect(html).not.toContain("the line on each bar");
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
