/**
 * Rebirth (#675): a player starts their level over at 1 for a permanent career
 * XP boost and a badge; their level tag shows the plain new level (#1916).
 * Lifetime XP never resets. The rules below are the only copy: the server, the site and the docs
 * page read them from here. Import free, so a client component can use it.
 * The perks past the boost (#756) are ./rebirth-perks; their types are here.
 */

/** Level-up chest rarities, lowest first (game/economy/levelup.ts). */
export const CHEST_RARITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
] as const;
export type ChestRarityName = (typeof CHEST_RARITIES)[number];

/** What a player's rebirths give them now. */
export interface RebirthPerks {
	/** Lowest rarity of a level-up chest ("Common": no floor). */
	chestFloor: ChestRarityName;
	/** Percent chance a level-up chest comes one rarity higher. */
	chestLuckPct: number;
	/** Percent more credits from level-ups and challenges. */
	creditPct: number;
	/** Lowest level-up credits, in cents. */
	levelUpMinCents: number;
	/** Milestones reached, by their rebirth number. */
	milestones: number[];
}

export interface RebirthRule {
	/** Career XP multiplier once this rebirth is done. */
	boost: number;
	/** The level the player must have reached since the last rebirth. */
	level: number;
}

/** Rebirth 1, 2, 3, 4, then 5 and every one after it (the last row repeats). */
export const REBIRTH_RULES: readonly RebirthRule[] = [
	{ boost: 1.5, level: 150 },
	{ boost: 2, level: 225 },
	{ boost: 2.5, level: 300 },
	{ boost: 3, level: 375 },
	{ boost: 3, level: 450 },
];

/** Number of rebirths that give a badge, kept for good. */
export const REBIRTH_BADGES: readonly number[] = [1, 2, 3, 4, 5, 10, 25, 50];

/** Chest every single rebirth gives. */
export const REBIRTH_CHEST_TIER = "legendary";

export const REBIRTH_PATH = "/api/me/rebirth";

/** Confirms listed by `GET /api/me/rebirth`, newest first. */
export const REBIRTH_HISTORY_MAX = 50;

const whole = (count: number | null | undefined): number =>
	Number.isFinite(count) ? Math.max(0, Math.floor(count as number)) : 0;

/** Rule of the `number`th rebirth (1 is the first). */
export function rebirthRule(number: number): RebirthRule {
	const index = Math.min(Math.max(1, whole(number)), REBIRTH_RULES.length) - 1;
	return REBIRTH_RULES[index] as RebirthRule;
}

/** Career XP multiplier of a player with `count` rebirths (1 without one). */
export const rebirthBoost = (count: number | null | undefined): number =>
	whole(count) === 0 ? 1 : rebirthRule(whole(count)).boost;

/** "R3", or null for a player without a rebirth. */
export const rebirthMark = (count: number | null | undefined): string | null =>
	whole(count) === 0 ? null : `R${whole(count)}`;

/** One confirm: one rebirth, or as many as the player asked for (#4587). */
export interface RebirthRecord {
	/** ISO time of the confirm. */
	at: string;
	/** Career XP multiplier after it. */
	boost: number;
	/** Legendary chests it gave: one per rebirth. */
	chests: number;
	/** Rebirths before it. */
	from: number;
	/** Level after it. */
	levelAfter: number;
	/** Level before it, counted since the rebirth before. */
	levelBefore: number;
	/** XP it used. Lifetime XP keeps it. */
	spentXp: number;
	/** Rebirths after it. */
	to: number;
}

/** What a confirm of some number of rebirths does (`planRebirth`). */
export interface RebirthPlan {
	boost: number;
	chests: number;
	levelAfter: number;
	spentXp: number;
	to: number;
}

export interface RebirthBadge {
	/** ISO time it was earned, null while it is not. */
	earnedAt: string | null;
	rebirths: number;
}

/** `GET /api/me/rebirth`. */
export interface RebirthStatus {
	badges: RebirthBadge[];
	/** Career XP multiplier now (1 without a rebirth). */
	boost: number;
	/** Rebirths so far. */
	count: number;
	history: RebirthRecord[];
	/** The level people see: counted since the last rebirth. */
	level: number;
	/** Level of all XP ever earned. */
	lifetimeLevel: number;
	/** All XP ever earned. Never resets. */
	lifetimeXp: number;
	next: {
		boost: number;
		/** Level the next rebirth needs. */
		level: number;
		number: number;
		/** XP since the last rebirth the next one needs, and what it uses. */
		xp: number;
	};
	/** What the rebirths so far give besides the boost (#756). */
	perks: RebirthPerks;
	/** The most the XP pays for; null while the player cannot rebirth. */
	plan: RebirthPlan | null;
	/** XP since the last rebirth. */
	xp: number;
}

/**
 * `POST /api/me/rebirth`: `from` is the number of rebirths the player saw when
 * they confirmed. A second click or a retry with the same `from` gets the
 * first answer again and does nothing more. `count` is how many rebirths to
 * do: 1 when it is left out, refused when the XP does not pay for all of them.
 */
export interface RebirthInput {
	count?: number;
	from: number;
}

export interface RebirthResult {
	rebirth: RebirthRecord;
	status: RebirthStatus;
}
