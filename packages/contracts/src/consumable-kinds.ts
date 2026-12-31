// The sub-categories of Consumable (#1829): items a player uses on another item
// they own. Each keeps its stored type ("Strangifier"), which the tool code,
// the routes and the game plugins go by; every list, filter and name a player
// reads says Consumable instead (./item-type-filter, ./item-type-names).
//
// A new tool is one more type in TOOL_TYPES and one entry each in ITEM_TYPES
// (./item-types) and SHOP_DECISIONS (./workshop-item-types), never one in
// SHOP_CATEGORIES (./shop-categories). No imports: every page reads this file.

/** The stored type of what is equipped and used up in the game. */
export const CONSUMABLE_TYPE = "Consumable";

export const CONSUMABLE_KIND_IDS = ["tool", "paint"] as const;
export type ConsumableKindId = (typeof CONSUMABLE_KIND_IDS)[number];

const TOOL_TYPES = [
	"Naming Tag",
	"Description Tag",
	"Strangifier",
	"Strange Count Transfer Tool",
	"Title Resizer",
	"Weapon Repair Kit",
	"Weapon Reinforcement Kit",
] as const;
const PAINT_TYPES = ["Paint Can"] as const;

/** A stored type that is listed under a sub-category of Consumable. */
export type ConsumableKindType =
	(typeof PAINT_TYPES)[number] | (typeof TOOL_TYPES)[number];

export interface ConsumableKind {
	id: ConsumableKindId;
	/** One of them: "Tool". */
	label: string;
	/** All of them, for chips, filters and titles: "Tools". */
	plural: string;
	/** The stored types (`StoreItem.type`) of its items. */
	types: readonly ConsumableKindType[];
}

/** Every sub-category, in the order the site lists them. */
export const CONSUMABLE_KINDS: readonly ConsumableKind[] = [
	{ id: "tool", label: "Tool", plural: "Tools", types: TOOL_TYPES },
	{ id: "paint", label: "Paint Can", plural: "Paint Cans", types: PAINT_TYPES },
];

/** Every stored type of the sub-categories, in their order. */
export const CONSUMABLE_KIND_TYPES: readonly ConsumableKindType[] =
	CONSUMABLE_KINDS.flatMap(({ types }) => types);

const KIND_OF_TYPE: ReadonlyMap<string, ConsumableKind> = new Map(
	CONSUMABLE_KINDS.flatMap((kind) =>
		kind.types.map((type): [string, ConsumableKind] => [type, kind])
	)
);

/** The stored types Consumable lists: all of them, or those of one kind. */
export const consumableTypes = (
	kind?: string | null
): readonly (ConsumableKindType | typeof CONSUMABLE_TYPE)[] =>
	CONSUMABLE_KINDS.find(({ id }) => id === kind)?.types ?? [
		CONSUMABLE_TYPE,
		...CONSUMABLE_KIND_TYPES,
	];

/** The sub-category of a stored type; null for every other type. */
export const consumableKindOf = (
	type: string | null | undefined
): ConsumableKind | null => KIND_OF_TYPE.get(type ?? "") ?? null;

/** The shop category an item of this stored type is in: "Consumable" for a tool. */
export const shopCategoryOf = (type: string | null | undefined): string =>
	consumableKindOf(type) ? CONSUMABLE_TYPE : (type ?? "");
