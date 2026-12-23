// The shop's categories (load_categories.php), "Any" first: the one list the
// website shop, the shop API and the in-game shop (`GET /api/game/v1/catalog`
// sends it to titan-store's Browse Shop, #1322) all read. Each entry is a
// stored item type; an item is in a category when its type is that entry,
// and players read the entry through `itemTypeName` (./item-type-names).
// A new category is one new entry here: the site's chips, the API filter and
// the game menu pick it up on their own.

export const SHOP_CATEGORIES = [
	"Any",
	"Miscellaneous",
	"Passive",
	"Consumable",
	"Battle Call",
	"Death Cry",
	"Medic Cry",
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
	"Chat Dye",
	"Name Dye",
	"Ubercharge Reaction",
	"Taunt Reaction",
	"Charge Reaction",
	"Emote",
	"REM",
	"Trail",
	"Dispenser Theme",
	"Spawn Music",
	"Upgrade Station Music",
	"Weapon",
	"Trading Card",
	"Chest",
	"Battle Pass",
	"Badge",
	"Event Coin",
	"Trash",
	// Text item types (./item-effects).
	"Prefix Divider",
	"Hud Title",
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Death Card",
	"Spectator Tag",
	"Dead Tag",
	"Chat Bubble",
	"Gravestone Message",
	// Worn next to the owner's name (./player-titles, #932).
	"Player Title",
	// Shown above the owner's Engineer buildings (./building-titles, #1346).
	"Building Title",
	// How a dead body looks in game (./death-ragdolls, #1485).
	"Death Ragdoll",
	// Used on a name tag or title to recolour it (./item-paint, #1357).
	"Paint Can",
	// Looks worn on the website: Flair and Wardrobe items (./site-items, #933).
	"Site Look",
] as const;

export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

/** The categories that hold items: every entry but "Any". */
export const SHOP_ITEM_CATEGORIES: readonly ShopCategory[] =
	SHOP_CATEGORIES.slice(1);
