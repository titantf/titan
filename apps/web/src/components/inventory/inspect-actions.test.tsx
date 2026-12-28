/// <reference types="bun" />
// The inspect window's buttons sit in rows on phones too (#1473): stacked one
// below the other, the pinned footer covered most of the item.
import { describe, expect, test } from "bun:test";
import { Dialog } from "@hype/ui/components/dialog";

import { asPresent } from "@/components/items/present";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { InspectBody } from "./inspect-dialog";
import type { InspectResult, InventoryRow } from "./types";

const TITLE = /<h2[^>]*data-slot="dialog-title"[^>]*>/;
const FOOTER_CLASS = /class="([^"]*)" data-slot="dialog-footer"/;

const ITEM: InventoryRow = {
	count: 1,
	description: "A hat.",
	favourite: false,
	function: "",
	id: "6b17c15cc0fdef37b62cd289",
	image: "",
	itemId: "6b17c15cc0fdef37b62cd290",
	legacyId: 7,
	limited: false,
	name: "Party Hat",
	price: 100,
	quality: "Rare",
	sale: 0,
	serial: 12_045,
	type: "Collectable",
};

const OWNER: NonNullable<InspectResult["actions"]> = {
	equipSlots: [],
	preview: false,
	primary: null,
	sellable: true,
	sellPrice: 60,
};

const HOLDER: InspectResult["owner"] = {
	avatar: "",
	isOwner: true,
	maxSlots: 0,
	name: "Scout",
	privateInventory: false,
	privateProfile: false,
	steamId: "76561190000000000",
};
const MEDAL: InventoryRow = {
	...ITEM,
	function: "medal:career-0-1",
	name: "Civilian I",
	type: "Medal",
};

const render = (actions: InspectResult["actions"], item = ITEM) =>
	renderWithSwitches(
		<Dialog open>
			<InspectBody
				actions={actions}
				item={asPresent(item)}
				onDone={() => undefined}
				owner={HOLDER}
			/>
		</Dialog>,
		allSwitches(true)
	);

// A long name ran under the close button in the corner.
test("the item's name stays clear of the close button", () => {
	expect(render(OWNER).match(TITLE)?.[0]).toContain("md:pr-8");
});

describe("the inspect window's buttons", () => {
	test("an item that stays with its owner has no market button", () => {
		expect(render({ ...OWNER, marketLocked: true })).not.toContain(
			"List on Market"
		);
	});

	test("a medal has Inspect, in your own and in another inventory", () => {
		for (const actions of [{ ...OWNER, marketLocked: true }, null]) {
			expect(render(actions, MEDAL)).toContain("Inspect</button>");
			expect(render(actions)).not.toContain("Inspect</button>");
		}
	});

	test("a broken weapon can only be looked at (#1599)", () => {
		const wear = { left: 212, max: 400, name: "Field-Tested", percent: 53 };
		const weapon = { ...ITEM, name: "Heavy's Minigun", type: "Custom Weapon" };
		const buttons = ["Hold to sell for", "List on Market", "Delete item"];
		const working = render(OWNER, { ...weapon, wear });
		const broken = render(OWNER, {
			...weapon,
			wear: { left: 0, max: 400, name: "Broken", percent: 0 },
		});
		for (const button of buttons) {
			expect(working).toContain(button);
			expect(broken).not.toContain(button);
		}
		expect(broken).toContain("Broken");
	});

	test("the market form opens here, not on the Market page", () => {
		expect(render(OWNER)).not.toContain("/market?sell=");
	});

	test("sit in rows, never in one column", () => {
		const html = render(OWNER);
		expect(html).toContain("List on Market");
		const classes = html.match(FOOTER_CLASS)?.[1]?.split(" ") ?? [];
		expect(classes).toContain("flex-row");
		expect(classes).toContain("flex-wrap");
		expect(classes).not.toContain("flex-col-reverse");
	});

	test("stay in view while a long window scrolls", () => {
		for (const actions of [OWNER, null]) {
			const html = render(actions, MEDAL);
			const classes = html.match(FOOTER_CLASS)?.[1]?.split(" ") ?? [];
			expect(classes).toContain("md:sticky");
			expect(classes).toContain("md:-bottom-4");
			// Solid, as the text of the item scrolls behind it, and the window's
			// own colour, as a strip of that stays beside it at the scrollbar.
			expect(classes).toContain("md:bg-popover");
			expect(classes).not.toContain("md:bg-muted");
		}
	});
});
