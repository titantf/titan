/// <reference types="bun" />
// The wear of a weapon kept in MvM (#1599) on the tile, the hover card and
// the inspect window; an item without wear shows nothing.
import { describe, expect, test } from "bun:test";
import type { WeaponWear } from "@hype/contracts/weapon-wear";
import { Dialog } from "@hype/ui/components/dialog";

import { asPresent } from "@/components/items/present";
import { ItemPreviewCard } from "@/components/items/preview/item-preview-card";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { InspectBody } from "./inspect-dialog";
import { ItemTile, tilePreview } from "./item-tile";
import type { InventoryRow } from "./types";

const TEXT = "Field-Tested, 212 of 400";
const METER = 'role="meter"';

const WEAR: WeaponWear = {
	left: 212,
	max: 400,
	name: "Field-Tested",
	percent: 53,
};

const PLAIN: InventoryRow = {
	count: 1,
	description: "",
	favourite: false,
	function: "",
	id: "6b17c15cc0fdef37b62cd289",
	image: "",
	itemId: "6b17c15cc0fdef37b62cd290",
	legacyId: 7,
	limited: false,
	name: "Robot Scattergun",
	price: 0,
	quality: "Rare",
	sale: 0,
	serial: 12_045,
	type: "Custom Weapon",
};
const WORN: InventoryRow = { ...PLAIN, wear: WEAR };
const LEGEND: InventoryRow = { ...PLAIN, wear: null };
const HIDDEN: InventoryRow = {
	...WORN,
	wrap: { at: "2026-12-20T00:00:00.000Z", by: null, self: false },
};

const PLACES = {
	card: (item: InventoryRow) => (
		<ItemPreviewCard item={tilePreview(asPresent(item))} />
	),
	inspect: (item: InventoryRow) => (
		<Dialog open>
			<InspectBody
				actions={null}
				item={asPresent(item)}
				onDone={() => undefined}
			/>
		</Dialog>
	),
	tile: (item: InventoryRow) => <ItemTile item={item} />,
};

for (const [name, place] of Object.entries(PLACES)) {
	const render = (item: InventoryRow) =>
		renderWithSwitches(place(item), allSwitches(true));

	describe(`wear on the ${name}`, () => {
		test("shows the name, the numbers and the bar", () => {
			const html = render(WORN);
			expect(html).toContain(TEXT);
			expect(html).toContain(METER);
			expect(html).toContain("width:53%");
		});

		test("shows nothing for an item that never wears", () => {
			expect(render(PLAIN)).not.toContain(METER);
			expect(render(LEGEND)).not.toContain(METER);
		});

		test("stays hidden inside someone else's present", () => {
			const html = render(HIDDEN);
			expect(html).not.toContain(METER);
			expect(html).not.toContain(TEXT);
		});
	});
}
