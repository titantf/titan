// Workshop items: the categories they can be submitted in (#1344) and where
// an accepted one goes, at what price (#1352). zod-free, for client bundles.
//
// Which item types are open, and what each one needs, is decided in
// ./workshop-item-types: a new shop category does not compile without it.
//
// Destinations are served live by `GET /api/workshop/destinations` (the
// Shop, each chest's drop pool, the Supply Store, each battle pass season):
// a new chest or season shows up there on its own. The creator picks one at
// creation and sets the price in that destination's currency; moderators
// can change both before accepting, and the accept puts the item there.
import { openItemTypes } from "./workshop-item-types";

/** The categories an item can be submitted in now. */
export const WORKSHOP_ITEM_CATEGORIES: readonly string[] = openItemTypes();

export const isWorkshopItemCategory = (type: string): boolean =>
	WORKSHOP_ITEM_CATEGORIES.includes(type);

export type WorkshopCurrency = "credits" | "gems";

export type WorkshopDestinationKind =
	| "battlepass"
	| "chest"
	| "shop"
	| "supply";

export interface WorkshopDestination {
	/** Currencies its price can be set in; empty = it has no price. */
	currencies: WorkshopCurrency[];
	/** One line for the picker: what happens to the item there. */
	description: string;
	/** "shop", "supply", "chest:<chest item id>", "battlepass:<season id>". */
	id: string;
	kind: WorkshopDestinationKind;
	label: string;
}

/** `GET /api/workshop/destinations`. */
export interface WorkshopDestinations {
	/** The categories an item can be submitted in now. */
	categories: string[];
	destinations: WorkshopDestination[];
}

/** Where a submission goes when accepted, and its price there. */
export interface WorkshopPlacement {
	/** null when the destination has no price. */
	currency: WorkshopCurrency | null;
	destination: string;
	/** credits: cents; gems: whole gems; 0 when the destination has no price. */
	price: number;
}

/** `PUT /api/workshop/submissions/:id/placement`. */
export interface WorkshopPlacementChange extends WorkshopPlacement {
	/** The pick the form was opened with: saved only while it still is the one. */
	seen?: WorkshopPlacement;
}

export const samePlacement = (
	a: WorkshopPlacement,
	b: WorkshopPlacement
): boolean =>
	a.currency === b.currency &&
	a.destination === b.destination &&
	a.price === b.price;

/** `GET /api/workshop/submissions/:id/placement`. */
export interface WorkshopPlacementView extends WorkshopPlacement {
	/** The viewer may change it: its creator while pending, or a moderator. */
	canEdit: boolean;
	/** Set once the accept put it there: the store item made. */
	itemId: string | null;
	label: string;
	/** false when the destination is gone (a retired chest, an ended season). */
	live: boolean;
	placedAt: string | null;
}

/** A submission that never chose: the Shop, at its suggested price. */
export const DEFAULT_DESTINATION = "shop";

export const destinationKindOf = (
	id: string
): WorkshopDestinationKind | null => {
	const [kind] = id.split(":");
	return kind === "shop" ||
		kind === "supply" ||
		kind === "chest" ||
		kind === "battlepass"
		? kind
		: null;
};

/** The chest or season id of "chest:<id>" / "battlepass:<id>". */
export const destinationRefOf = (id: string): string | null => {
	const [, ref] = id.split(":");
	return ref ?? null;
};

/** Highest price: 1,000,000.00 credits (the store's own ceiling) or 1,000,000 gems. */
export const WORKSHOP_PRICE_MAX: Record<WorkshopCurrency, number> = {
	credits: 100_000_000,
	gems: 1_000_000,
};

/** Price in cents of a Shop or chest item whose creator set none (#1330). */
export const WORKSHOP_DEFAULT_PRICE = 42_000;
