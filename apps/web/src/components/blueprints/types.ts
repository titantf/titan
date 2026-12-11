// Data shapes of Blueprints (crafting). None of this is on the server yet:
// these are the shapes the design needs. Move them to
// `@hype/contracts/blueprints` when the routes land.

/** As much of an item definition as crafting shows. */
export interface CraftItemDef {
	description?: string;
	image: string;
	itemId: string;
	name: string;
	quality: string;
	/** Item type, as in the inventory filter ("Trail", "Consumable", ...). */
	type: string;
}

/** Why an owned item can never go into a blueprint. */
export type CraftLock =
	| "uncraftable"
	| "equipped"
	| "listed"
	| "trade"
	| "favourite";

/** One item of the player's inventory (one row, never a stack). */
export interface OwnedItem extends CraftItemDef {
	acquiredAt: string;
	/** "Crafted by" mark: the name of the player who made it. */
	craftedBy?: string;
	/** Worn in any loadout preset. */
	equipped: boolean;
	favourite: boolean;
	id: string;
	/** Part of an open trade offer. */
	inTrade: boolean;
	/** Listed on the market. */
	listed: boolean;
	tradable: boolean;
	/** The item attribute "Not usable in crafting". */
	uncraftable: boolean;
}

/** What one row of slots accepts. Every field that is set must match. */
export interface InputMatch {
	itemId?: string;
	quality?: string;
	type?: string;
}

export interface BlueprintInput {
	/** How many items this row takes. */
	count: number;
	/**
	 * Rows with the same group text are drawn as one row under that text
	 * (nine single cards read as "one of each card").
	 */
	group?: string;
	id: string;
	/** The exact item, when `match.itemId` is set (to draw its outline). */
	item?: CraftItemDef;
	match: InputMatch;
	/** All items of the row must be copies of one item. */
	same?: boolean;
}

export interface PoolEntry {
	item: CraftItemDef;
	/** Relative weight. The chance is weight / sum of weights. */
	weight: number;
}

export type BlueprintOutput =
	| { item: CraftItemDef; kind: "fixed"; quantity: number }
	| {
			entries: PoolEntry[];
			kind: "pool";
			/** The result is never the item that was put in (a re-roll). */
			noRepeat?: boolean;
			/** Every entry of a pool has this quality. */
			quality: string;
	  };

export type BlueprintCategory = "scrap" | "upgrade" | "reroll" | "sets";

export interface Blueprint {
	category: BlueprintCategory;
	/** Crafts per player and day, or null for no limit. */
	dailyLimit: number | null;
	description: string;
	id: string;
	inputs: BlueprintInput[];
	name: string;
	/** Sheet number, shown as "No. 06". */
	number: number;
	output: BlueprintOutput;
}

/** Who is looking. Null when signed out. */
export interface CraftViewer {
	name: string;
	userId: string;
}

/** One finished craft, for "Your last crafts" and the ownership log. */
export interface CraftRecord {
	blueprintId: string;
	blueprintName: string;
	craftedAt: string;
	/** The items that were destroyed. */
	destroyed: CraftItemDef[];
	id: string;
	quantity: number;
	result: CraftItemDef;
	/** False when any destroyed item was untradable. */
	tradable: boolean;
}

/** What happened to a picked item between picking it and confirming. */
export type GoneReason = "sold" | "traded" | "gifted" | "deleted";

/** Everything the Blueprints page loads for a signed-in player. */
export interface CraftingState {
	/** Crafts done today, by blueprint id (only limited blueprints). */
	craftedToday: Record<string, number>;
	history: CraftRecord[];
	inventory: OwnedItem[];
	viewer: CraftViewer;
}

/** POST body: the picked inventory row ids, by slot key (see `slotsOf`). */
export interface CraftRequest {
	blueprintId: string;
	inputs: Record<string, string>;
}

/** 409 answer when the picked items changed before the craft. */
export interface CraftRefusal {
	code: "inputs_changed";
	gone: { id: string; reason: GoneReason }[];
}
