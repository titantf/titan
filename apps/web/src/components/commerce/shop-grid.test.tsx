/// <reference types="bun" />

import { expect, test } from "bun:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { SAMPLE_SHOP_ITEMS } from "./commerce-sample";
import { TileFooter } from "./shop-grid";

// The seasonal page draws the shop's tiles: signing in there went to /shop.
test("signed out, a tile's button comes back to the page it is on", () => {
	const [item] = SAMPLE_SHOP_ITEMS;
	for (const path of ["/shop", "/shop/seasonal"]) {
		const html = renderWithSwitches(
			<PathnameContext.Provider value={path}>
				{item ? <TileFooter item={item} onEquip={() => undefined} /> : null}
			</PathnameContext.Provider>,
			null
		);
		expect(html).toContain(`callbackURL=${encodeURIComponent(path)}&amp;`);
	}
});
