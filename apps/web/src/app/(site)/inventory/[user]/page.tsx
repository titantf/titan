import type { Metadata } from "next";

import { INVENTORY_FIRST_PAGE } from "@/components/inventory/constants";
import { InventoryBrowser } from "@/components/inventory/inventory-browser";
import type { InventoryPage } from "@/components/inventory/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Browse a player's inventory.",
	title: "Inventory",
};

/** inventory/{id}: someone's inventory by SteamID (any format) or legacy user id. */
export default async function UserInventoryPage({
	params,
}: {
	params: Promise<{ user: string }>;
}) {
	const user = decodeURIComponent((await params).user);
	// First page on the server: the grid is in the first HTML instead of
	// waiting for hydration + a browser fetch. Errors (private, unknown user)
	// fall through to the client, which renders its own unavailable state.
	const initialPage = await apiGet<InventoryPage>(
		`/api/inventory/users/${encodeURIComponent(user)}/items`,
		{ ...INVENTORY_FIRST_PAGE, mode: "inspect" }
	).catch(() => undefined);
	return <InventoryBrowser initialPage={initialPage} user={user} />;
}
