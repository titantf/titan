// Steam's GetPlayerItems names no item: it sends definition indexes. Names,
// icons and the classes that can use an item come from the TF2 item catalog
// of the trading board, which registers itself here when it loads. The port
// is the two lookups the backpack mapping needs, so this module does not
// depend on where the catalog reads its files.

import type { CatalogItem } from "@hype/contracts/tf2-trading/items";

export interface Tf2ItemCatalog {
	/** The name of an unusual effect by its id. */
	effectName: (id: number) => string | undefined;
	/** The catalog entry of a definition index. */
	item: (defindex: number) => CatalogItem | undefined;
}

let registered: Tf2ItemCatalog | null = null;

/** Registers the catalog backpack reads name items with (null removes it). */
export function setTf2ItemCatalog(catalog: Tf2ItemCatalog | null): void {
	registered = catalog;
}

export function getTf2ItemCatalog(): Tf2ItemCatalog | null {
	return registered;
}
