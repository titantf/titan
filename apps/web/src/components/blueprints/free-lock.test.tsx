/// <reference types="bun" />
// A message about a locked item comes with the button that frees it (#1525).
import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { LockedRows } from "./free-lock";
import { ITEMS } from "./sample-blueprints";
import { bp, own } from "./test-kit";
import type { OwnedItem } from "./types";
import { WorkbenchNotes } from "./workbench-notes";

const noop = () => undefined;

const rows = (...items: OwnedItem[]) =>
	renderWithSwitches(<LockedRows items={items} onFree={noop} />, null);

const notes = (inventory: OwnedItem[], stuck: OwnedItem[] = []) =>
	renderWithSwitches(
		<WorkbenchNotes
			blueprint={bp("legendary-forge")}
			inventory={inventory}
			limit={null}
			lost={[]}
			onFree={noop}
			stuck={stuck}
			times={0}
		/>,
		null
	);

describe("the button next to a locked item", () => {
	test("does what the item needs", () => {
		expect(rows(own(ITEMS.blade, { equipped: true }))).toContain(
			'aria-label="Unequip: Rare Blade Trail"'
		);
		expect(rows(own(ITEMS.blade, { favourite: true }))).toContain(
			'aria-label="Remove heart: Rare Blade Trail"'
		);
		expect(rows(own(ITEMS.blade, { listed: true }))).toContain(
			'aria-label="Remove listing: Rare Blade Trail"'
		);
		expect(rows(own(ITEMS.blade, { inTrade: true }))).toContain(
			'aria-label="Cancel trade: Rare Blade Trail"'
		);
	});

	test("an uncraftable item says why and has no button", () => {
		const html = rows(own(ITEMS.blade, { uncraftable: true }));
		expect(html).toContain("Not usable in crafting");
		expect(html).not.toContain("<button");
	});
});

describe("the note under the sheet", () => {
	test("frees the items that would fit, three of them by name", () => {
		const heart = () => own(ITEMS.energyBall, { favourite: true });
		const html = notes([heart(), heart(), heart(), heart()]);
		expect(html.split(">Remove heart<")).toHaveLength(4);
		expect(html).toContain("1 more item under Your items.");
	});

	test("frees a picked item that was listed since", () => {
		const html = notes([], [own(ITEMS.dna, { listed: true })]);
		expect(html).toContain("An item you picked cannot go in now");
		expect(html).toContain(">Remove listing<");
	});
});
