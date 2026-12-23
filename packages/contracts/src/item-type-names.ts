// Player-facing names of item types (#846). Seven types got new names; the
// stored type (store items, inventory rows, loadout categories, enum values,
// URL params, plugin keys) keeps the old one so existing items, loadouts and
// links keep working. Everything players read goes through `itemTypeName`,
// and searches and filters accept both names.

/** Stored type -> the name players see. Types not listed keep their name. */
export const ITEM_TYPE_NAMES: Readonly<Record<string, string>> = {
	"Battle Call": "Battle Cry",
	"Chat Dye": "Chat Paint",
	"Dispenser Theme": "Dispenser Music",
	"Medic Cry": "Medic Call",
	"Name Dye": "Name Paint",
	// #945: titles are stored as "Player Title", apart from the old "Hud Title".
	"Player Title": "Title",
	"Taunt Reaction": "Taunt Music",
	"Ubercharge Reaction": "Ubercharge Music",
};

/** Plural player-facing names of the renamed types. */
export const ITEM_TYPE_PLURALS: Readonly<Record<string, string>> = {
	"Battle Call": "Battle Cries",
	"Chat Dye": "Chat Paints",
	"Dispenser Theme": "Dispenser Music",
	"Medic Cry": "Medic Calls",
	"Name Dye": "Name Paints",
	"Player Title": "Titles",
	"Taunt Reaction": "Taunt Music",
	"Ubercharge Reaction": "Ubercharge Music",
};

const STORED_BY_NAME: ReadonlyMap<string, string> = new Map(
	Object.entries(ITEM_TYPE_NAMES).map(([stored, name]) => [
		name.toLowerCase(),
		stored,
	])
);

/** "Battle Call" -> "Battle Cry"; any other type comes back as it is. */
export function itemTypeName(type: string): string {
	return Object.hasOwn(ITEM_TYPE_NAMES, type)
		? (ITEM_TYPE_NAMES[type] ?? type)
		: type;
}

/** Plural name for a list heading: "Battle Cries", else `fallback`. */
export function itemTypePlural(type: string, fallback: string): string {
	return Object.hasOwn(ITEM_TYPE_PLURALS, type)
		? (ITEM_TYPE_PLURALS[type] ?? fallback)
		: fallback;
}

/**
 * The stored type for a filter value: a new name ("Battle Cry", any case)
 * becomes the stored one ("Battle Call"); anything else is returned as it is.
 */
export function storedItemType(value: string): string {
	return STORED_BY_NAME.get(value.trim().toLowerCase()) ?? value;
}

/**
 * Stored types without a filter of their own -> the filter they are listed
 * under. A weapon kept from MvM is stored as "Custom Weapon" (game-contract
 * KEPT_WEAPON_ITEM_TYPE) and is a weapon like any other to its owner (#1598).
 */
const FILTER_OF_TYPE: Readonly<Record<string, string>> = {
	"Custom Weapon": "Weapon",
};

/**
 * The filter an item type is listed under, from its stored or player-facing
 * name: "Custom Weapon" -> "Weapon", "Battle Cry" -> "Battle Call". Every list
 * that filters items by type or counts them per type compares these.
 */
export function itemFilterType(type: string): string {
	const stored = storedItemType(type);
	return Object.hasOwn(FILTER_OF_TYPE, stored)
		? (FILTER_OF_TYPE[stored] ?? stored)
		: stored;
}

/** `text` with each `from` name (any case) replaced by its `to` name. */
function swapTypeNames(
	text: string,
	pairs: ReadonlyArray<readonly [string, string]>
): string {
	let swapped = text;
	for (const [from, to] of pairs) {
		const at = swapped.toLowerCase().indexOf(from.toLowerCase());
		if (at !== -1) {
			swapped = `${swapped.slice(0, at)}${to}${swapped.slice(at + from.length)}`;
		}
	}
	return swapped;
}

const NEW_TO_STORED = Object.entries(ITEM_TYPE_NAMES).map(
	([stored, name]) => [name, stored] as const
);
const STORED_TO_NEW = Object.entries(ITEM_TYPE_NAMES).map(
	([stored, name]) => [stored, name] as const
);

/**
 * The texts a search should try: the search itself and, when it holds a
 * type name, the same text with the other name. "Battle Cry: Trager" also
 * finds an item still named "Battle Call: Trager", and "Battle Call: Trager"
 * finds it once renamed to "Battle Cry: Trager".
 */
export function itemTypeSearchTexts(search: string): string[] {
	const texts = [search];
	for (const pairs of [NEW_TO_STORED, STORED_TO_NEW]) {
		const swapped = swapTypeNames(search, pairs);
		if (!texts.includes(swapped)) {
			texts.push(swapped);
		}
	}
	return texts;
}
