/// <reference types="bun" />
// The action in the item popover is about the copy the popover shows (#4640).
import { describe, expect, test } from "bun:test";
import type { CatalogMine } from "@hype/contracts/item-catalog-schemas";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { createQueryClient } from "@/components/providers";
import type { Me } from "@/lib/types";

import { ActTile } from "./act-tile";

const ITEM = "6b17c15cc0fdef37b62cd290";
const SHOWN = "6b17c15cc0fdef37b62cd291";
const OTHER = "6b17c15cc0fdef37b62cd292";

/** The tile, when the server picks a copy to use and the shown one is `shown`. */
function tile(copy: number | string | null, shown: CatalogMine["copy"]) {
	const me = { user: { id: "u1" } } as unknown as Me;
	const client = createQueryClient({ me });
	const mine = (copyId: string | null, one: CatalogMine["copy"]) =>
		client.setQueryData([...INVENTORY_KEY, "mine", ITEM, copyId], {
			copies: 2,
			copy: one,
			sellableId: null,
		} satisfies CatalogMine);
	mine(null, { action: "use", id: OTHER });
	mine(SHOWN, shown);
	return renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={client}>
				<ActTile
					className=""
					copy={copy}
					detail="x2"
					itemId={ITEM}
					link={<a href="/inventory">Inventory</a>}
					onPress={() => undefined}
				/>
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
}

describe("the copy of the action in the item popover", () => {
	test("your own copy: what that one can do, never another one", () => {
		expect(tile(SHOWN, { action: "open", id: SHOWN })).toContain("Open");
		const gone = tile(SHOWN, null);
		expect(gone).toContain("Inventory");
		expect(gone).not.toContain("Use");
	});

	test("an item, or a copy known by its serial: one you own", () => {
		expect(tile(null, null)).toContain("Use");
		expect(tile(1234, null)).toContain("Use");
	});
});
