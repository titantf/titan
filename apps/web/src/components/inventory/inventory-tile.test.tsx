/// <reference types="bun" />
// Which copy the card of an inventory tile acts on (#4640). The Inventory tab of
// your own profile asks by Steam ID, not as "me": the owner in the answer says it.
import { describe, expect, test } from "bun:test";

import { InventoryTile } from "./inventory-tile";
import type { InventoryRow } from "./types";

const COPY = "6b17c15cc0fdef37b62cd291";
const row = {
	count: 1,
	favourite: false,
	id: COPY,
	itemId: "6b17c15cc0fdef37b62cd290",
	name: "Paper Hat",
	serial: 1234,
} as unknown as InventoryRow;

/** The copy the tile gives its card, in an inventory of `owner`. */
const copyOf = (owner: { isOwner: boolean } | undefined) =>
	InventoryTile({
		grouped: false,
		leaving: false,
		onPick: () => undefined,
		owner,
		priority: false,
		row,
		selected: false,
	}).props.copyId;

describe("the copy of an inventory tile", () => {
	test("your own inventory, your profile too: exactly this copy", () => {
		expect(copyOf({ isOwner: true })).toBe(COPY);
	});

	test("another player's: none, so the card offers one you own", () => {
		expect(copyOf({ isOwner: false })).toBeUndefined();
		expect(copyOf(undefined)).toBeUndefined();
	});
});
