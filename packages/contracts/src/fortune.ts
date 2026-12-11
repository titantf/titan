/**
 * Fort Fortune: request and response schemas of `/api/fortune`. The name,
 * the maps and every number are zod free in ./fortune-catalog, the pure rules
 * in ./fortune-rules (client bundles import those).
 *
 * The client sends only choices (a bet, a landmark, a crate, a player); every
 * result in here is decided by the server. Other players appear only as a
 * `FortunePlayer` with Steam id, name, avatar and level.
 */
import { z } from "zod";

import { arcadeWeekSchema } from "./farm";
import {
	FORTUNE_BETS,
	FORTUNE_RULES,
	FORTUNE_SYMBOLS,
	isFortuneBet,
} from "./fortune-catalog";
import { steamId64Schema } from "./tf2-trading/steam";

const isoDate = z.string();
const count = z.number().int().min(0);

/* -------------------------------- requests -------------------------------- */

export const fortuneSymbolSchema = z.enum(FORTUNE_SYMBOLS);

/** One of `FORTUNE_BETS`, the spins a pull costs and what multiplies its outcome. */
export const fortuneBetSchema = z
	.number()
	.int()
	.refine(isFortuneBet, `The bet must be one of ${FORTUNE_BETS.join(", ")}`);

/** A landmark id of the catalog (the server checks it against the player's map). */
export const fortuneLandmarkIdSchema = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Not a landmark id")
	.max(40);

export const fortuneSpinSchema = z.object({ bet: fortuneBetSchema });
export const fortuneLandmarkSchema = z.object({
	landmarkId: fortuneLandmarkIdSchema,
});
export const fortuneTargetSchema = z.object({ steamId: steamId64Schema });
export const fortuneRaidPickSchema = z.object({
	spot: z
		.number()
		.int()
		.min(0)
		.max(FORTUNE_RULES.raidCratePercent.length - 1),
});
export const fortuneSteamIdParamSchema = z.object({ steamId: steamId64Schema });

/* --------------------------------- players -------------------------------- */

/** All another player ever shows of themselves in this game. */
export const fortunePlayerSchema = z.object({
	avatarUrl: z.string(),
	/** Maps finished + 1. */
	level: z.number().int().min(1),
	name: z.string(),
	steamId: z.string(),
});
export type FortunePlayer = z.infer<typeof fortunePlayerSchema>;

/* ----------------------------------- map ---------------------------------- */

export const fortuneLandmarkStateSchema = z.object({
	/** Hit by an attack: must be repaired before its next stage. */
	damaged: z.boolean(),
	id: z.string(),
	maxStage: z.number().int(),
	/** Cost of the next stage; null when finished. */
	nextCostCoins: count.nullable(),
	/** Cost of the repair; null when not damaged. */
	repairCostCoins: count.nullable(),
	/** 0 = not built, `maxStage` = finished. */
	stage: count,
});
export type FortuneLandmarkState = z.infer<typeof fortuneLandmarkStateSchema>;

export const fortuneMapStateSchema = z.object({
	/** All landmarks at `maxStage` and none damaged. */
	complete: z.boolean(),
	/** 0 based position in the map list. */
	index: count,
	landmarks: z.array(fortuneLandmarkStateSchema),
	mapId: z.string(),
});
export type FortuneMapState = z.infer<typeof fortuneMapStateSchema>;

/* --------------------------------- pending -------------------------------- */

export const fortuneTargetLandmarkSchema = z.object({
	/** False for a landmark with nothing built: it cannot be hit. */
	attackable: z.boolean(),
	damaged: z.boolean(),
	id: z.string(),
	maxStage: z.number().int(),
	stage: count,
});

export const fortunePendingAttackSchema = z.object({
	bet: z.number().int(),
	/** Friends and revenge targets the player may pick instead. */
	canSwitch: z.array(fortunePlayerSchema),
	/** Seconds until the server plays it itself (no hit, the smaller payout). */
	expiresInSeconds: count,
	kind: z.literal("attack"),
	/** The target's map as it stands now. */
	map: z.object({
		landmarks: z.array(fortuneTargetLandmarkSchema),
		mapId: z.string(),
	}),
	target: fortunePlayerSchema,
});
export type FortunePendingAttack = z.infer<typeof fortunePendingAttackSchema>;

export const fortuneCrateSchema = z.object({ coins: count, spot: count });

export const fortunePendingRaidSchema = z.object({
	bet: z.number().int(),
	/** Seconds until the server closes it (the crates not opened stay shut). */
	expiresInSeconds: count,
	kind: z.literal("raid"),
	/** The target's map, for the backdrop. */
	mapId: z.string(),
	/** Crates opened so far, in the order they were opened. */
	opened: z.array(fortuneCrateSchema),
	/** Crates the player opens in all. */
	picks: count,
	/** Crates to choose from. */
	spots: z.number().int(),
	/** What the target holds that can be taken. */
	stashCoins: count,
	/** The server's pick; a raid target cannot be switched. */
	target: fortunePlayerSchema,
});
export type FortunePendingRaid = z.infer<typeof fortunePendingRaidSchema>;

export const fortunePendingSchema = z.discriminatedUnion("kind", [
	fortunePendingAttackSchema,
	fortunePendingRaidSchema,
]);
export type FortunePending = z.infer<typeof fortunePendingSchema>;

/* ---------------------------------- hits ---------------------------------- */

export const fortuneHitSchema = z.object({
	at: isoDate,
	/** An Uber absorbed it. */
	blocked: z.boolean(),
	by: fortunePlayerSchema,
	canRevenge: z.boolean(),
	coinsLost: count,
	id: z.string(),
	kind: z.enum(["attack", "raid"]),
	/** Attack only. */
	landmarkId: z.string().nullable(),
	mapId: z.string(),
});
export type FortuneHit = z.infer<typeof fortuneHitSchema>;

/* ---------------------------------- state --------------------------------- */

export const fortuneStateSchema = z.object({
	/** Allowed bets. */
	bets: z.array(z.number().int()),
	checkIn: z.object({
		done: z.boolean(),
		nextAt: isoDate,
		/** Bonus spins of the daily check-in. */
		spins: z.number().int(),
	}),
	/** This game's own coins, whole numbers. */
	coins: count,
	/** Who hit you, newest first. */
	hits: z.object({ items: z.array(fortuneHitSchema), unread: count }),
	/** Maps finished + 1. */
	level: z.number().int().min(1),
	/** The map being built now. */
	map: fortuneMapStateSchema,
	/** An attack or raid that must be played before the next spin. */
	pending: fortunePendingSchema.nullable(),
	serverTime: isoDate,
	/** Ubers held. */
	shields: z.object({ cap: z.number().int(), count }),
	spins: z.object({
		/** Regen stops here (bonus spins may go above). */
		cap: z.number().int(),
		count,
		/** Seconds until regen reaches the cap (0 when there). */
		fullInSeconds: count,
		/** Seconds to the next regen spin; null while at or above the cap. */
		nextInSeconds: count.nullable(),
		perHour: z.number(),
	}),
	/** Landmark stages built in total: the leaderboard's order. */
	stars: count,
	/** The weekly credit cap shared with Titan Farm (map rewards pay inside it). */
	week: arcadeWeekSchema,
});
export type FortuneState = z.infer<typeof fortuneStateSchema>;

/* --------------------------------- results -------------------------------- */

export const fortuneOutcomeSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("none") }),
	z.object({ coins: count, kind: z.literal("coins") }),
	z.object({ kind: z.literal("spins"), spins: count }),
	/** `added` false: the Ubers were full and the line paid coins instead. */
	z.object({ added: z.boolean(), kind: z.literal("shield") }),
	/** `state.pending` is now an attack. */
	z.object({ kind: z.literal("attack") }),
	/** `state.pending` is now a raid. */
	z.object({ kind: z.literal("raid") }),
]);
export type FortuneOutcome = z.infer<typeof fortuneOutcomeSchema>;

export const fortuneSpinResultSchema = z.object({
	bet: z.number().int(),
	/** Coins this spin paid in total (0 when none). */
	coins: count,
	outcome: fortuneOutcomeSchema,
	/** Reels (0 to 2) whose faces paid, to light them; empty when nothing paid. */
	paylines: z.array(z.number().int().min(0).max(2)),
	/** The final faces, left to right, exactly as rolled. */
	reels: z.tuple([
		fortuneSymbolSchema,
		fortuneSymbolSchema,
		fortuneSymbolSchema,
	]),
	/** A key of this spin, so an animation never plays the same spin twice. */
	spinId: z.string().min(1),
	state: fortuneStateSchema,
});
export type FortuneSpinResult = z.infer<typeof fortuneSpinResultSchema>;

/** Answer of a build and of a repair (a repair never changes the stage). */
export const fortuneBuildResultSchema = z.object({
	landmarkId: z.string(),
	/** True on the build or repair that finishes the map. */
	mapComplete: z.boolean(),
	/** The map that just unlocked. */
	nextMapId: z.string().nullable(),
	/** Only when `mapComplete` (null when the last map is finished again). */
	reward: z
		.object({
			/** Credits held back because the weekly cap was reached. */
			cappedCents: count,
			/** Credits paid to the wallet (the map's credits minus `cappedCents`). */
			creditsCents: count,
			xp: count,
		})
		.nullable(),
	spentCoins: count,
	/** The landmark's stage after the call. */
	stage: count,
	/** The landmark's stage before the call. */
	stageBefore: count,
	state: fortuneStateSchema,
});
export type FortuneBuildResult = z.infer<typeof fortuneBuildResultSchema>;

export const fortuneAttackTargetResultSchema = z.object({
	pending: fortunePendingAttackSchema,
	state: fortuneStateSchema,
});
export type FortuneAttackTargetResult = z.infer<
	typeof fortuneAttackTargetResultSchema
>;

export const fortuneAttackResultSchema = z.object({
	/** Their Uber took the hit. */
	blocked: z.boolean(),
	/** Smaller when blocked. */
	coinsWon: count,
	damagedAfter: z.boolean(),
	landmarkId: z.string(),
	/** Ubers the target still holds after blocking; null when the hit landed. */
	shieldsLeft: count.nullable(),
	stageAfter: count,
	state: fortuneStateSchema,
	target: fortunePlayerSchema,
});
export type FortuneAttackResult = z.infer<typeof fortuneAttackResultSchema>;

export const fortuneRaidPickResultSchema = z.object({
	/** 0 = an empty crate. */
	coins: count,
	/** True after the last pick. */
	done: z.boolean(),
	picksLeft: count,
	/** All the crates, only when done. */
	revealed: z.array(fortuneCrateSchema).nullable(),
	spot: count,
	state: fortuneStateSchema,
	/** Running total of this raid. */
	totalCoins: count,
});
export type FortuneRaidPickResult = z.infer<typeof fortuneRaidPickResultSchema>;

export const fortuneCheckInResultSchema = z.object({
	/** Bonus spins added. */
	spins: count,
	state: fortuneStateSchema,
});
export type FortuneCheckInResult = z.infer<typeof fortuneCheckInResultSchema>;

export const fortuneHitsReadResultSchema = z.object({
	state: fortuneStateSchema,
});
export type FortuneHitsReadResult = z.infer<typeof fortuneHitsReadResultSchema>;

export const fortuneLeaderboardSchema = z.object({
	/** The caller's own place; null before the first spin. */
	me: z.object({ rank: z.number().int().min(1), stars: count }).nullable(),
	rows: z.array(
		z.object({
			mapId: z.string(),
			player: fortunePlayerSchema,
			rank: z.number().int().min(1),
			stars: count,
		})
	),
});
export type FortuneLeaderboard = z.infer<typeof fortuneLeaderboardSchema>;

export const fortunePlayerViewSchema = z.object({
	map: fortuneMapStateSchema,
	player: fortunePlayerSchema,
});
export type FortunePlayerView = z.infer<typeof fortunePlayerViewSchema>;
