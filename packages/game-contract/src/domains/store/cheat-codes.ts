// Store domain: the cheat code catalogue (personal and shared codes), the
// item function that names one and its caps. Re-exported by domains/store.ts.

/**
 * Personal codes change only what the user sees or hears; shared codes give
 * every player on the server the same effect at once (legacy `cheatcode.shared`).
 */
export const CHEAT_CODE_KINDS = ["personal", "shared"] as const;
export type CheatCodeKind = (typeof CHEAT_CODE_KINDS)[number];

export interface CheatCodeDef {
	/** One line for the docs, the shop and `!cheats`. */
	readonly description: string;
	readonly key: string;
	readonly kind: CheatCodeKind;
	readonly name: string;
	/** Seconds one unit adds. */
	readonly seconds: number;
	/** Code word the chat announces ("<player> used the cheat code <word>"). */
	readonly word: string;
}

/**
 * Cheat code catalogue. An item is a cheat code when its type is
 * `Miscellaneous` and its function is `Item_CheatCode_<key>` (key matched
 * case-insensitively). titan-cheats keeps the same keys in its own table.
 */
export const CHEAT_CODES = [
	{
		description: "Your voice lines play at a high pitch.",
		key: "helium",
		kind: "personal",
		name: "Helium",
		seconds: 900,
		word: "SQUEAKY",
	},
	{
		description: "Your voice lines play at a low pitch.",
		key: "baritone",
		kind: "personal",
		name: "Baritone",
		seconds: 900,
		word: "DEEPVOICE",
	},
	{
		description: "Players you kill leave a golden statue ragdoll.",
		key: "midas",
		kind: "personal",
		name: "Midas Touch",
		seconds: 900,
		word: "GOLDFINGER",
	},
	{
		description: "You see the world through Pyrovision.",
		key: "pyroland",
		kind: "personal",
		name: "Pyroland",
		seconds: 900,
		word: "RAINBOWS",
	},
	{
		description: "Your body colour cycles through the rainbow.",
		key: "disco",
		kind: "personal",
		name: "Disco",
		seconds: 900,
		word: "STAYINALIVE",
	},
	{
		description: "Low gravity for everyone on the server.",
		key: "moonwalk",
		kind: "shared",
		name: "Moonwalk",
		seconds: 300,
		word: "LOWGRAV",
	},
	{
		description: "Every player on the server gets a big head.",
		key: "bigheads",
		kind: "shared",
		name: "Big Heads",
		seconds: 300,
		word: "BIGHEADMODE",
	},
	{
		description: "Every player on the server shrinks.",
		key: "tinytown",
		kind: "shared",
		name: "Tiny Town",
		seconds: 300,
		word: "SMALLFRY",
	},
	{
		description: "Birthday mode for the whole server.",
		key: "party",
		kind: "shared",
		name: "Party Mode",
		seconds: 300,
		word: "PARTYTIME",
	},
] as const satisfies readonly CheatCodeDef[];
export type CheatCodeKey = (typeof CHEAT_CODES)[number]["key"];

/** Item function of a cheat code: `Item_CheatCode_<key>`. */
export const CHEAT_CODE_FUNCTION_PREFIX = "Item_CheatCode_";
const CHEAT_CODE_FUNCTION_RE =
	/^[Ii][Tt][Ee][Mm]_[Cc][Hh][Ee][Aa][Tt][Cc][Oo][Dd][Ee]_(?<code>[A-Za-z0-9]{1,32})$/u;

/** Item type every cheat code item must have. */
export const CHEAT_CODE_ITEM_TYPE = "Miscellaneous";

/** True for any `Item_CheatCode_…` function (known key or not). */
export const isCheatCodeFunction = (fn: string): boolean =>
	fn.toLowerCase().startsWith(CHEAT_CODE_FUNCTION_PREFIX.toLowerCase());

/** The catalogue row of an item function (key case-insensitive), or null. */
export function cheatCodeOf(fn: string): CheatCodeDef | null {
	const key = CHEAT_CODE_FUNCTION_RE.exec(fn)?.[1]?.toLowerCase();
	return CHEAT_CODES.find((c) => c.key === key) ?? null;
}

/** A personal code is extended up to this many seconds from now. */
export const CHEAT_PERSONAL_CAP_SECONDS = 3600;
/** After a shared code ends, the same server refuses another for this long. */
export const CHEAT_SHARED_COOLDOWN_SECONDS = 600;
