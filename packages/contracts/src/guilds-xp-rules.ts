// Guild XP and the guild level (#245): what a member's play adds to the guild,
// the daily cap, how much XP a level takes and what each level gives. The
// server adds the XP and pays the rewards (services/guilds/xp.ts); the web
// draws with the same numbers. Re-exported by ./guilds-rules. No imports
// (zod-free).

/* -------------------------------- earning --------------------------------- */

/** What adds guild XP. Contracts made by players add none: two friends could trade them. */
export const GUILD_XP_SOURCES = [
	"contract",
	"challenge",
	"daily",
	"group",
	"team",
	"supply",
] as const;
export type GuildXpSource = (typeof GUILD_XP_SOURCES)[number];

/**
 * Guild XP for each: a contract turned in, a challenge finished, a daily
 * contract finished, a group contract finished, a team contract won, and each
 * fragment out of a supply drop or supply chest.
 */
export const GUILD_XP_PER: Readonly<Record<GuildXpSource, number>> = {
	challenge: 50,
	contract: 100,
	daily: 50,
	group: 50,
	supply: 10,
	team: 25,
};

/** Most guild XP one member can add in a day (UTC). */
export const GUILD_XP_DAILY_CAP = 300;

/** What `source` adds for a member who added `today` already: cut at the cap. */
export const guildXpToAdd = (source: GuildXpSource, today: number): number =>
	Math.max(0, Math.min(GUILD_XP_PER[source], GUILD_XP_DAILY_CAP - today));

/** The UTC day of the cap, "2026-12-25". */
export const guildXpDay = (at: number): string =>
	new Date(at).toISOString().slice(0, 10);

/**
 * Guild XP a member must have added to their guild before level rewards are
 * paid to them: a seat alone earns nothing.
 */
export const GUILD_LEVEL_REWARD_MIN_XP = 100;

/* --------------------------------- levels --------------------------------- */

/** The guild's own level (not the member GL of ./guilds-rules). */
export const MAX_LEVEL = 30;
/** Guild XP to go from `level` to the next one. */
export const xpForLevel = (level: number): number => 1000 * level;

export function guildLevel(xp: number): {
	into: number;
	level: number;
	need: number;
} {
	let level = 1;
	let left = Math.max(0, Math.floor(xp));
	while (level < MAX_LEVEL && left >= xpForLevel(level)) {
		left -= xpForLevel(level);
		level += 1;
	}
	return level >= MAX_LEVEL
		? { into: 0, level, need: 0 }
		: { into: left, level, need: xpForLevel(level) };
}

/** Field patterns every guild has from day one (picked from its id). */
export const BANNER_PATTERNS = [
	"plain",
	"split",
	"chevron",
	"stripes",
	"border",
] as const;
/** Patterns a guild level unlocks; these need the stored `pattern` field. */
export const BANNER_PATTERNS_EARNED = ["quarter", "saltire"] as const;
export type BannerPattern =
	(typeof BANNER_PATTERNS)[number] | (typeof BANNER_PATTERNS_EARNED)[number];

export type UnlockKind = "pass" | "pattern" | "shelf" | "tag" | "trim";
export interface Unlock {
	kind: UnlockKind;
	label: string;
	level: number;
	/** Battle pass XP a "pass" unlock pays every member. */
	passXp?: number;
	/** The banner pattern a "pattern" unlock is drawn with. */
	pattern?: BannerPattern;
	/** The look of the tag a "tag" unlock gives. */
	tagStyle?: "outlined" | "solid";
}

const pass = (level: number, passXp: number): Unlock => ({
	kind: "pass",
	label: `${passXp} battle pass XP`,
	level,
	passXp,
});

/**
 * What each level gives, one thing per level from 2 to MAX_LEVEL: a look for
 * the guild, or battle pass XP for every member. Never power, credits or items.
 */
export const UNLOCKS: Unlock[] = [
	{
		kind: "pattern",
		label: "Banner pattern of your choice",
		level: 2,
		pattern: "stripes",
	},
	{ kind: "tag", label: "Outlined tag", level: 3, tagStyle: "outlined" },
	{ kind: "shelf", label: "Shelf place 7", level: 4 },
	{ kind: "pattern", label: "Quartered banner", level: 5, pattern: "quarter" },
	pass(6, 50),
	{ kind: "trim", label: "Gold banner trim", level: 7 },
	{ kind: "shelf", label: "Shelf place 8", level: 8 },
	pass(9, 50),
	{ kind: "pattern", label: "Saltire banner", level: 10, pattern: "saltire" },
	pass(11, 50),
	{ kind: "tag", label: "Solid colour tag", level: 12, tagStyle: "solid" },
	pass(13, 50),
	pass(14, 50),
	{ kind: "shelf", label: "Shelf places 9 and 10", level: 15 },
	pass(16, 50),
	pass(17, 50),
	pass(18, 50),
	pass(19, 50),
	pass(20, 100),
	pass(21, 50),
	pass(22, 50),
	pass(23, 50),
	pass(24, 50),
	pass(25, 100),
	pass(26, 50),
	pass(27, 50),
	pass(28, 50),
	pass(29, 50),
	pass(30, 200),
];

/** What `level` gave, for the guild log. */
export const unlockAt = (level: number): Unlock | null =>
	UNLOCKS.find((u) => u.level === level) ?? null;

/** The levels above `from` up to `to` that pay battle pass XP. */
export const passRewards = (
	from: number,
	to: number
): { level: number; passXp: number }[] =>
	UNLOCKS.flatMap((u) =>
		u.passXp && u.level > from && u.level <= to
			? [{ level: u.level, passXp: u.passXp }]
			: []
	);

/** The looks a level carries: the tag's style and the banner's trim. */
export function levelLooks(level: number): {
	tagStyle: "outlined" | "solid" | null;
	trim: "gold" | "none";
} {
	const have = UNLOCKS.filter((u) => u.level <= level);
	return {
		tagStyle: have.findLast((u) => u.tagStyle)?.tagStyle ?? null,
		trim: have.some((u) => u.kind === "trim") ? "gold" : "none",
	};
}

/** The level a guild needs before its owner can pick `pattern`. */
export const patternLevel = (pattern: BannerPattern): number =>
	(BANNER_PATTERNS as readonly BannerPattern[]).includes(pattern)
		? (UNLOCKS.find((u) => u.kind === "pattern")?.level ?? 1)
		: (UNLOCKS.find((u) => u.pattern === pattern)?.level ?? MAX_LEVEL);

export const nextUnlock = (level: number): Unlock | null =>
	UNLOCKS.find((u) => u.level > level) ?? null;

const BASE_SHELF_SLOTS = 6;
const SHELF_STEPS: [level: number, slots: number][] = [
	[4, 7],
	[8, 8],
	[15, 10],
];

/** Trophies the shelf can show at this level. */
export const shelfSlots = (level: number): number =>
	SHELF_STEPS.reduce(
		(slots, [at, total]) => (level >= at ? total : slots),
		BASE_SHELF_SLOTS
	);
