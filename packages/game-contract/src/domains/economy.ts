// Domain contract: economy — owned by the economy domain (ARCHITECTURE.md §15.2).
//
// Economy, progression and supply (§6, §6.1, §12, §13):
// - counters `xp:<reason>` (BASE milli-XP; the server applies every boost through
//   the reward kernel's boost provider) and `stat:<key>`;
// - time-based rewards (gems, lucky coins, time XP) derived from `playtime:*`
//   seconds by `applyPlaytimeRewards` (exported by the economy service and called
//   by the players-chat `playtime` prefix handler; there is no `economy.tick`);
// - `economy.loot` (floor loot, supply drops/chests/faucets, item drops): the
//   server rolls and grants, the plugin only says what was picked up;
// - snapshot sections `wallet`, `stats` and `season`, server section `boosts`.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";
import { ObjectIdString, UnixSeconds } from "../common";
import type { XpReasonRate } from "../registry";
import {
	defineCounterPrefix,
	defineEvent,
	defineSection,
	defineServerSection,
	defineXpReasons,
} from "../registry";

export * from "./economy/reads";

/** Domain key. */
export const economyDomain = "economy" as const;

/* -------------------------------- XP reasons -------------------------------- */

/**
 * Base XP per award (legacy `titan/progression/event.sp`, `titan/law/oddity.sp`).
 * The plugin sends `round(baseXp × 1000)` milli-XP per award; the server boosts.
 */
export const ECONOMY_XP_BASE = {
	assist: 15,
	endgameItem: 250,
	episodeCompleted: 2000,
	giantAssist: 3,
	giantKill: 15,
	kill: 30,
	missionCompleted: 2000,
	oddity: 25,
	pinKnocked: 0.1,
	robotAssist: 0.1625,
	robotKill: 0.325,
	roundComplete: 300,
	roundWon: 500,
	tankDestroyed: 50,
	waveCompleted: 200,
	waveFinished: 100,
	zombieAssist: 0.05,
	zombieKill: 0.1,
} as const;

export type EconomyXpReason = keyof typeof ECONOMY_XP_BASE;

/** Plausibility caps per reason (`XpReasonRate`). */
const XP_REASON_RATES: Record<EconomyXpReason, XpReasonRate> = {
	assist: {
		description: "Assist on a human kill.",
		perDay: 20_000,
		perMinute: 30,
	},
	endgameItem: {
		description: "Collected the map's end-game oddity (law_spawn).",
		perDay: 10,
		perMinute: 1,
	},
	episodeCompleted: {
		description: "Machine Attacks episode completed (≥ 25 min).",
		perDay: 4,
		perMinute: 1,
	},
	giantAssist: {
		description: "Assist on a giant robot (MvM).",
		perDay: 5000,
		perMinute: 20,
	},
	giantKill: {
		description: "Giant robot destroyed (MvM).",
		perDay: 5000,
		perMinute: 20,
	},
	kill: { description: "Human player killed.", perDay: 20_000, perMinute: 30 },
	missionCompleted: {
		description: "MvM mission completed.",
		perDay: 8,
		perMinute: 1,
	},
	oddity: {
		description: "Oddity collectible picked up.",
		perDay: 200,
		perMinute: 5,
	},
	pinKnocked: {
		description: "Bowling pin knocked.",
		perDay: 50_000,
		perMinute: 120,
	},
	robotAssist: {
		description: "Assist on a robot (MvM).",
		perDay: 100_000,
		perMinute: 300,
	},
	robotKill: {
		description: "Robot destroyed (MvM).",
		perDay: 100_000,
		perMinute: 300,
	},
	roundComplete: {
		description: "Round finished on the losing team.",
		perDay: 1000,
		perMinute: 2,
	},
	roundWon: {
		description: "Round won (arena: 475 when dead).",
		perDay: 1000,
		perMinute: 2,
	},
	tankDestroyed: {
		description: "MvM tank destroyed (every player).",
		perDay: 500,
		perMinute: 3,
	},
	waveCompleted: {
		description: "MvM wave completed (not the last).",
		perDay: 300,
		perMinute: 2,
	},
	waveFinished: {
		description: "MvM wave failed/finished.",
		perDay: 300,
		perMinute: 2,
	},
	zombieAssist: {
		description: "Assist on a zombie kill.",
		perDay: 100_000,
		perMinute: 300,
	},
	zombieKill: {
		description: "Zombie killed.",
		perDay: 100_000,
		perMinute: 300,
	},
};

/** Registered XP reasons (counter keys `xp:<reason>`). */
export const ECONOMY_XP_REASONS = defineXpReasons(
	"economy",
	ECONOMY_XP_BASE,
	XP_REASON_RATES
);

/* --------------------------------- AFK rules --------------------------------- */

/**
 * AFK rules (owner request seq 2079). The plugin only reports facts (the idle
 * detector's state of the earner and of the victim); the server applies the
 * shares below.
 * - `idleSeconds`: a human is AFK after this many seconds without any button
 *   or mouse change (vendored idlesystem.smx, cvar `sm_idlesystem_allowed`,
 *   set by titan-server/cvars.sp). The flag clears on the next input.
 * - `keepPct`: share of XP an AFK player keeps, for awards (`xp:<reason>:afk`)
 *   and for "Time Played" (the `playtime:afk` seconds).
 * - `victimKeepPct`: share of XP for a kill or assist on an AFK human
 *   (`xp:<reason>:afkVictim`).
 */
export const AFK_RULES = {
	idleSeconds: 60,
	keepPct: 20,
	victimKeepPct: 0,
} as const;

/** Modifiers of an `xp:<reason>:<modifier>` counter key. */
export const XP_MODIFIERS = ["afk", "afkVictim"] as const;
export type XpModifier = (typeof XP_MODIFIERS)[number];

/** Percent of the base XP the server keeps for a modifier (none = 100). */
export function xpKeepPct(modifier: XpModifier | undefined): number {
	if (modifier === "afk") {
		return AFK_RULES.keepPct;
	}
	if (modifier === "afkVictim") {
		return AFK_RULES.victimKeepPct;
	}
	return 100;
}

/* -------------------------------- counters -------------------------------- */

export const xpCounterPrefix = defineCounterPrefix({
	description: `Base milli-XP per registered reason (\`xp:<reason>\`). Optional modifiers: \`xp:<reason>:afk\` for awards earned while the idle detector says the earner is AFK (the server keeps ${AFK_RULES.keepPct} %), \`xp:<reason>:afkVictim\` for a kill or assist on a human the idle detector says is AFK (the server keeps ${AFK_RULES.victimKeepPct} %). AFK means ${AFK_RULES.idleSeconds} s without a button or mouse change. Capped per reason; boosts (raid, event, twilight, Friday, sponsor, low player count, supercharge) are applied server-side by the reward kernel. Ignored on \`dev\` servers (legacy: no XP on dev).`,
	domain: "economy",
	examples: ["xp:kill", "xp:robotKill", "xp:kill:afk", "xp:kill:afkVictim"],
	prefix: "xp",
});

/** Allowed `stat:<key>` keys: Profile.stats fields, plus `adSeconds` (HTML MOTD enabled, gem ads bonus). */
export const STAT_KEYS = [
	"kills",
	"assists",
	"deaths",
	"robotKills",
	"robotAssists",
	"robotDeaths",
	"roundsWon",
	"adSeconds",
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export const statCounterPrefix = defineCounterPrefix({
	cap: { burst: 240, perDay: 200_000, perMinute: 120 },
	description:
		"Career stats (`Profile.stats.<key>` += delta, hot `stats.<key>`). `stat:roundsWon` also grants 1 lucky coin per round won (+1 on Mondays). `stat:adSeconds` (seconds played with the HTML MOTD enabled) feeds the gem drop ads bonus and is not stored as a stat. Unknown keys are ignored.",
	domain: "economy",
	examples: [
		"stat:kills",
		"stat:robotDeaths",
		"stat:roundsWon",
		"stat:adSeconds",
	],
	prefix: "stat",
});

/* --------------------------------- events --------------------------------- */

export const LOOT_KINDS = [
	"item",
	"gems",
	"xpBadge",
	"xpVial",
	"crumpkin",
	"fragment",
	"faucet",
] as const;
export type LootKind = (typeof LOOT_KINDS)[number];

export const LOOT_SOURCES = [
	"death",
	"timer",
	"drop",
	"supplyDrop",
	"supplyChest",
	"vault",
	"faucet",
] as const;
export type LootSource = (typeof LOOT_SOURCES)[number];

export const LootPayload = z
	.object({
		kind: z.enum(LOOT_KINDS),
		/** `looter` = the player who broke the faucet; `team` = a team mate of the looter. */
		role: z.enum(["looter", "team"]).default("team"),
		/** Faucet roll ticket from `GET /supply/faucet` (required for `kind: "faucet"`). */
		rollId: ObjectIdString.optional(),
		source: z.enum(LOOT_SOURCES).default("death"),
	})
	.refine((p) => p.kind !== "faucet" || p.rollId !== undefined, {
		message: "rollId is required for faucet loot",
		path: ["rollId"],
	});
export type LootPayload = z.infer<typeof LootPayload>;

export const LootItem = z.object({
	itemId: ObjectIdString,
	name: z.string(),
	quality: z.string(),
});

export const LootResult = z.object({
	granted: z.object({
		cents: z.number().int().min(0),
		gems: z.number().int().min(0),
		items: z.array(LootItem),
		luckycoins: z.number().int().min(0),
		/** XP actually added to the score (boosted where the reward is boosted). */
		xp: z.number().int().min(0),
	}),
	kind: z.enum(LOOT_KINDS),
	/** Why nothing was granted (`NO_DROP`: the timer roll missed; `NO_ITEM`: empty catalog). */
	skipped: z.string().optional(),
});
export type LootResult = z.infer<typeof LootResult>;

export const economyLoot = defineEvent({
	class: "value",
	description:
		"A player picked up loot (floor gems/badges/vials, supply drop/chest fragments, faucet XP, item drops) or the 20-minute item-drop timer fired for them. The server rolls every amount with fair RNG (gems: 50 % a boosted gem drop, else 1 lucky coin; xpBadge 1–49 XP; xpVial 1 000–50 000 XP; timer items 1/30, 1/20 on weekends), enforces hourly caps per kind (`LOOT_CAP`) and grants through the reward kernel. `faucet` needs the roll ticket of `GET /supply/faucet`; each player claims a ticket once and only the first claimer may be `looter`.",
	domain: "economy",
	emitters: ["titan-supply", "titan-economy"],
	limits: { perPlayerPerMinute: 60, perServerPerMinute: 600 },
	payload: LootPayload,
	result: LootResult,
	type: "economy.loot",
});

/* -------------------------------- sections -------------------------------- */

export const WalletSectionSchema = z.object({
	/** Integer cents. */
	credits: z.number().int(),
	gems: z.number().int(),
	luckycoins: z.number().int(),
	tokens: z.number().int(),
});
export type WalletSection = z.infer<typeof WalletSectionSchema>;

export const walletSection = defineSection({
	description: "Balances of the player (credits in integer cents).",
	domain: "economy",
	name: "wallet",
	schema: WalletSectionSchema,
	visibility: "private",
});

export const StatsSectionSchema = z.object({
	assists: z.number().int(),
	deaths: z.number().int(),
	kills: z.number().int(),
	questsCompleted: z.number().int(),
	robotAssists: z.number().int(),
	robotDeaths: z.number().int(),
	robotKills: z.number().int(),
	roundsWon: z.number().int(),
});
export type StatsSection = z.infer<typeof StatsSectionSchema>;

export const statsSection = defineSection({
	description: "Career stats (`Profile.stats`).",
	domain: "economy",
	name: "stats",
	schema: StatsSectionSchema,
	visibility: "public",
});

export const SeasonSectionSchema = z.object({
	/** Season end (exclusive), unix seconds. */
	endsAt: UnixSeconds,
	/** Season level (1 at 0 XP, curve in `season.ts`, no cap). */
	level: z.number().int().min(1),
	/** Season number (Season 1, 2, ...). */
	number: z.number().int().min(1),
	/** Season XP: the same whole XP the reward kernel adds to the score. */
	xp: z.number().int().min(0),
	/** XP the current level needs in total to reach the next one. */
	xpForNextLevel: z.number().int().min(1),
	/** XP earned inside the current level. */
	xpIntoLevel: z.number().int().min(0),
});
export type SeasonSection = z.infer<typeof SeasonSectionSchema>;

export const seasonSection = defineSection({
	description:
		"The current season (a UTC calendar month) and the player's season XP and level (level n needs 1000 + 250 x (n - 1) XP to reach n + 1, no cap). Every profile XP grant also adds the same XP to the season. `null` before the first season opens. Grants patch the hot paths; the rev bumps when the player's season row changes (first XP of a new season included).",
	domain: "economy",
	name: "season",
	schema: SeasonSectionSchema,
	visibility: "public",
});

const BoostFlag = z.object({
	active: z.boolean(),
	/** Additive multiplier ×100 (legacy `flXP × n` added on top of the base). */
	bonusPct: z.number().int(),
	name: z.string(),
});

export const BoostsSectionSchema = z.object({
	/** Server-side additive XP boosts in force now (display; the server recomputes per award). */
	xp: z.object({
		dailyRaid: BoostFlag,
		event: BoostFlag,
		friday: BoostFlag,
		/** Extra Friday bonus for players with "titan.tf" in their name. */
		fridayNameTag: BoostFlag,
		/** < 5 players (< 3 in MvM). */
		lowPlayers: BoostFlag,
		sponsor: BoostFlag,
		twilight: BoostFlag,
	}),
	/** Session-time supercharge tiers (seconds connected → additive bonus ×100). */
	supercharge: z.array(
		z.object({ bonusPct: z.number().int(), seconds: z.number().int() })
	),
	/** Gem drop bonuses (+n gems per drop). */
	gems: z.object({
		ads: z.number().int(),
		dailyRaid: z.boolean(),
		event: z.string(),
		plus: z.number().int(),
		twilight: z.boolean(),
		weekendNameTag: z.boolean(),
	}),
	luckyMonday: z.boolean(),
	/** Time-reward rates (seconds of playtime per drop; AFK seconds earn only the AFK share of time XP). */
	rates: z.object({
		gemSeconds: z.number().int(),
		luckySeconds: z.number().int(),
		timeXpBase: z.number().int(),
		timeXpSeconds: z.number().int(),
	}),
	raid: z.object({ active: z.boolean(), gamemode: z.string() }),
	sponsorSteamId: z.string(),
	/** Local time of the server's region used for twilight/weekday rules. */
	time: z.object({
		hour: z.number().int(),
		timeZone: z.string(),
		weekday: z.string(),
	}),
	/** XP reasons with their base milli-XP (display estimates in TitanEconomy_AwardXP). */
	xpReasons: z.array(
		z.object({ baseMilliXp: z.number().int(), reason: z.string() })
	),
	/** Level curve (legacy CalculateLevel): 1 000 XP per level up to `linearUntil`, then `perLevelAfter`. */
	levelCurve: z.object({
		linearPerLevel: z.number().int(),
		linearUntil: z.number().int(),
		perLevelAfter: z.number().int(),
	}),
});
export type BoostsSection = z.infer<typeof BoostsSectionSchema>;

export const boostsServerSection = defineServerSection({
	description:
		"XP/gem/lucky-coin boosts in force for the calling server (daily raid, event boosts, twilight, Friday, weekend, sponsor), time-reward rates, supercharge tiers, XP reasons and the level curve (display only; every value is recomputed server-side).",
	domain: "economy",
	name: "boosts",
	schema: BoostsSectionSchema,
});
