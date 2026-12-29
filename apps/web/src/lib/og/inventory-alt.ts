/**
 * The text that stands for the share picture of a player's inventory and
 * collection. Next asks for it on every view of the page, not only when the
 * picture is drawn, so it comes from the read the page makes anyway: `apiGet`
 * makes one call per render for the same address. The picture itself has its
 * own reads (./inventory-model.ts).
 */
import type {
	CollectionResponse,
	InventoryPage,
} from "@hype/contracts/inventory";

import { INVENTORY_FIRST_PAGE } from "@/components/inventory/constants";
import type { CollectionView } from "@/config/collection-views";
import { apiGet } from "@/lib/api";

import {
	collectionAltText,
	ownerIsOpen,
	ownerName,
	userKey,
} from "./inventory-model";
import { countOf } from "./text";

/** The first page of the Inventory tab, as the tab itself asks for it. */
export const readFirstItems = (steamId: string): Promise<InventoryPage> =>
	apiGet<InventoryPage>(
		`/api/inventory/users/${encodeURIComponent(steamId)}/items`,
		{ ...INVENTORY_FIRST_PAGE, mode: "inspect" }
	);

/** One view of a collection, without how many of each item the player had. */
export const readPlayerCollection = (
	user: string,
	view: CollectionView
): Promise<CollectionResponse> =>
	apiGet<CollectionResponse>(
		`/api/inventory/collection/${encodeURIComponent(user)}`,
		{ counts: "0", view }
	);

/**
 * "Heavy's inventory on titan.tf: 1,203 items". Null when a signed-out visitor
 * may not see the items, also for the owner, whose own read has them.
 */
export async function inventoryAlt(
	segment: string | undefined
): Promise<{ alt: string } | null> {
	if (!(segment && userKey(segment))) {
		return null;
	}
	const page = await readFirstItems(segment).catch(() => null);
	if (!(page && (await ownerIsOpen(page.owner)))) {
		return null;
	}
	const total = countOf(page.summary.total, "item");
	return { alt: `${ownerName(page.owner)}'s inventory on titan.tf: ${total}` };
}

/** "Heavy's collection book on titan.tf: 214 of 1,050 items (20%)". */
export async function collectionAlt(
	segment: string | undefined,
	view: CollectionView
): Promise<{ alt: string } | null> {
	if (!(segment && userKey(segment))) {
		return null;
	}
	const data = await readPlayerCollection(segment, view).catch(() => null);
	return data && (await ownerIsOpen(data.owner))
		? { alt: collectionAltText(data) }
		: null;
}
