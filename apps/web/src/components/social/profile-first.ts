import type { CollectionTop } from "@/components/inventory/collection-top";
import type { InventoryPage } from "@/components/inventory/types";
import type { CollectionView } from "@/config/collection-views";

/** What the server read for the tab a profile opened on, for the first HTML. */
export interface ProfileFirst {
	collection?: { top: CollectionTop; view: CollectionView };
	inventory?: InventoryPage;
}
