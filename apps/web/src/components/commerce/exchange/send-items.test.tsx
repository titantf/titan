/// <reference types="bun" />
// An item picked for a player and then sold, listed or traded (#6206): the
// Send dialog names it and gives a way to take it out. It drew an empty tile.
import { describe, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { marketPickerItem } from "@/components/market/market-picker";
import type { InventoryEntry } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { createQueryClient } from "@/components/providers";

import { SendItems } from "./send-items";

const entry = (id: string, name: string): InventoryEntry => ({
	favourite: false,
	inventoryItemId: id,
	item: {
		description: "",
		id: `item-${id}`,
		image: "",
		legacyId: null,
		name,
		price: 0,
		quality: "Unique",
		type: "weapon",
	},
});

const KEPT = entry("65a000000000000000000001", "Ambassador");
const SOLD = entry("65a000000000000000000002", "Dead Ringer");

/** The dialog's items with both picked; `now` = the inventory as loaded last. */
function markup(now?: InventoryEntry[]): string {
	const client = createQueryClient({ me: null });
	if (now) {
		client.setQueryData([...MARKET_KEY, "inventory"], { items: now });
	}
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<SendItems
				onChange={() => undefined}
				selected={[KEPT, SOLD].map((e) =>
					marketPickerItem(e.inventoryItemId, e.item)
				)}
			/>
		</QueryClientProvider>
	);
}

describe("SendItems", () => {
	test("names a picked item that is gone, and offers to take it out", () => {
		const html = markup([KEPT]);
		expect(html).toContain("This item cannot go into the offer now:");
		expect(html).toContain("Dead Ringer");
		expect(html).toContain("No longer in your inventory.");
		expect(html).toContain("Take it out");
		expect(html).toContain("Remove Ambassador");
		expect(html).not.toContain("Remove Dead Ringer");
	});

	test("names a picked item that is on hold, with the reason (#6244)", () => {
		const trade = "On hold until 3 January.";
		const html = markup([KEPT, { ...SOLD, refusals: { trade } }]);
		expect(html).toContain("This item cannot go into the offer now:");
		expect(html).toContain("Dead Ringer");
		expect(html).toContain(trade);
		expect(html).toContain("Remove Ambassador");
		expect(html).not.toContain("Remove Dead Ringer");
	});

	test("says nothing while every pick is there, or the list still loads", () => {
		for (const html of [markup([KEPT, SOLD]), markup()]) {
			expect(html).toContain("Remove Ambassador");
			expect(html).toContain("Remove Dead Ringer");
			expect(html).not.toContain("cannot go into the offer");
		}
	});
});
