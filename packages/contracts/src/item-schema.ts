// Item schema helpers shared by the server, web, native and the game catalog:
// one explanation per item type (instead of a copy pasted into every item's
// description) and item level ranges. The game servers get both through the
// versioned shop catalog (`catalog` server section, GET /api/game/v1/catalog).

/**
 * What every item of a type does, written once. Item descriptions keep only
 * what is special about the item itself. Keys are item types; types that
 * contain a key (such as "Limited Name Tag") use the longest matching key.
 * New types add one line here.
 */
export const ITEM_TYPE_EXPLANATIONS: Readonly<Record<string, string>> = {
	Badge: "Equip it to your badge slot to show it off.",
	"Battle Call":
		"Replaces your Battle Cry voice lines. Equip it to a battle cry slot, then pick it in game from the Battle Cry voice command or by typing bc in the console.",
	"Battle Pass": "Unlocks the battle pass track for the season it belongs to.",
	"Bounty Head":
		"A trophy from a bounty you collected. It stays with you: it cannot be sold, traded, staked or given.",
	"Building Title":
		"Equip it to your Building Title slot to show its words in its colour above your Sentry Gun, Dispenser and Teleporters in game.",
	"Charge Reaction": "Equip it to play its sound when you charge in game.",
	"Chat Bubble":
		"Equip it to a chat bubble slot, then show its phrase above your head in game with !cb.",
	"Chat Dye": "Equip it to colour the text of your chat messages in game.",
	"Chemistry Set":
		"Start it on the Chemistry page and feed it copies of the item it names. When it is full, complete it to get one copy of that item in the set's rarity.",
	Chest:
		"Open it from your inventory to receive one random item from its collection.",
	Consumable:
		"Equip it to a consumable slot, then use it in game. Each use spends one copy.",
	"Dead Tag":
		"Equip it to show its tag instead of *DEAD* in front of your name in game chat while you are dead.",
	"Death Card":
		"Equip it to show its quote to the player who kills you in game.",
	"Death Cry": "Equip it to play its sound when you die in game.",
	"Death Ragdoll":
		"Equip it to your own body for when you die, to the players you kill, or to both. Their own Death Ragdoll goes first on their body.",
	"Dispenser Theme":
		"Equip it to loop its music from every dispenser you build, until the dispenser is gone.",
	Emote:
		"Express yourself on the battlefield. Equip it to an emote slot, then show it above your head in game by typing em in the console.",
	"Event Coin": "A keepsake from a community event.",
	"Gravestone Message":
		"Equip it to leave a gravestone with its message where you die in game. Players near the stone see it above the stone.",
	"Hud Title":
		"Equip it to show its title on the target HUD of teammates who aim at you in game.",
	"Join Message":
		"Equip it to greet the server with its message when you join in game.",
	"Join Team Message":
		"Equip it to announce its message when you join a team in game.",
	"Leave Message":
		"Equip it to say goodbye with its message when you leave a server in game.",
	"Medic Cry": "Equip it to play its sound when you call for a medic in game.",
	Miscellaneous:
		"A general item. Some can be used or opened from your inventory.",
	"Name Dye": "Equip it to colour your name in chat in game.",
	"Name Tag": "Equip it to show its tag in front of your name in chat in game.",
	"Paint Can":
		"Use it on a name tag or title you own to repaint it in its colour. Painting again replaces the colour, and you can remove the paint.",
	Passive: "Works while it is in your backpack. There is nothing to equip.",
	"Prefix Divider":
		"Equip it to put its symbols between your name and your message in game chat.",
	REM: "Equip it to a REM slot: when your team wins a round, it can play as the round end music for everyone.",
	"Site Look":
		"Wear it on the website: open your Loadout and pick it there. It stays yours to wear for as long as you hold a copy.",
	"Spawn Music":
		"Equip it to loop its music for you while you are in your team's spawn room in game. It stops when you leave.",
	"Spectator Tag":
		"Equip it to show its tag instead of *SPEC* in front of your name in game chat while you spectate.",
	"Taunt Reaction": "Equip it to play its sound when you taunt in game.",
	"Trading Card":
		"Collect every card of a series to craft the series reward on the Trading Cards page.",
	Trail: "Equip it to leave its trail behind you while you move in game.",
	Trash: "This item has been burnt and has no use. You can delete it.",
	"Ubercharge Reaction":
		"Equip it to play its music clip when you deploy an ÜberCharge in game.",
	"Upgrade Station Music":
		"Equip it to loop its music for you while you are in an MvM upgrade station in game. It stops when you leave or the wave starts.",
	Weapon: "Gives its weapon to the class it is made for in game.",
};

const EXPLANATION_KEYS_LONGEST_FIRST = Object.keys(ITEM_TYPE_EXPLANATIONS).sort(
	(a, b) => b.length - a.length
);

/** The shared explanation of an item type, or null when the type has none. */
export function itemTypeExplanation(
	type: string | null | undefined
): string | null {
	const t = (type ?? "").trim();
	if (!t) {
		return null;
	}
	if (Object.hasOwn(ITEM_TYPE_EXPLANATIONS, t)) {
		return ITEM_TYPE_EXPLANATIONS[t] ?? null;
	}
	const key = EXPLANATION_KEYS_LONGEST_FIRST.find((k) => t.includes(k));
	return key ? (ITEM_TYPE_EXPLANATIONS[key] ?? null) : null;
}

/* ------------------------------- keepsakes -------------------------------- */

const KEEPSAKE_TYPE = /\b(badge|bounty head|medal)s?\b/i;

/**
 * Badges, medals and bounty heads (#52) are keepsakes: their owner can never
 * delete one (#1469).
 * It goes by the item type, so every new badge and medal is covered.
 */
export const isKeepsakeItemType = (type: string | null | undefined): boolean =>
	KEEPSAKE_TYPE.test(type ?? "");

/* --------------------------------- levels --------------------------------- */

/** TF2 item levels run 1 to 100; the same bounds apply here. */
export const ITEM_LEVEL_MIN = 1;
export const ITEM_LEVEL_MAX = 100;

export interface ItemLevelRange {
	max: number;
	min: number;
}

const clampLevel = (n: number) =>
	Math.min(ITEM_LEVEL_MAX, Math.max(ITEM_LEVEL_MIN, Math.trunc(n)));

const positive = (n: unknown): number | null =>
	typeof n === "number" && Number.isFinite(n) && n >= ITEM_LEVEL_MIN ? n : null;

/**
 * The level range of an item definition (legacy item_minlevel and
 * item_maxlevel). 0 or missing on both ends means the item has no level; one
 * end set means a fixed level; a reversed range is put in order.
 */
export function itemLevelRange(def: {
	maxLevel?: number | null;
	minLevel?: number | null;
}): ItemLevelRange | null {
	const lo = positive(def.minLevel);
	const hi = positive(def.maxLevel);
	if (lo === null && hi === null) {
		return null;
	}
	const a = clampLevel(lo ?? hi ?? ITEM_LEVEL_MIN);
	const b = clampLevel(hi ?? lo ?? ITEM_LEVEL_MIN);
	return { max: Math.max(a, b), min: Math.min(a, b) };
}

/** "Level 42 Trail" (TF2 style). Null level: just the type. */
export function itemLevelLabel(
	level: number | null | undefined,
	type: string
): string {
	return typeof level === "number" && level >= ITEM_LEVEL_MIN
		? `Level ${level} ${type}`.trim()
		: type;
}

/** "Level 1-100" or "Level 5" for a definition's range (null: no level). */
export function itemLevelRangeLabel(
	range: ItemLevelRange | null
): string | null {
	if (!range) {
		return null;
	}
	return range.min === range.max
		? `Level ${range.min}`
		: `Level ${range.min}-${range.max}`;
}
