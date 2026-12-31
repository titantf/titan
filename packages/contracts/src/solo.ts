/**
 * Mines, Plinko and Slide (#6313) wire contracts (`/api/casino/mines/*`,
 * `/plinko/*`, `/slide/*`): one player against the table, Lucky Coins only.
 * The rules are in ./solo-rules, ./mines-rules, ./plinko-rules and
 * ./slide-rules. Multipliers are whole hundredths: 231 is 2.31x.
 *
 * The result of a round is fixed and its hash is shown before the bet (`next`).
 * No answer says where the mines are while a round of Mines is open.
 */
import { z } from "zod";

import { MINES_MAX, MINES_MIN, MINES_TILES } from "./mines-rules";
import { PLINKO_RISKS } from "./plinko-rules";
import { SLIDE_MAX_TARGET, SLIDE_MIN_TARGET } from "./slide-rules";
import { SOLO_GAMES, SOLO_TABLES } from "./solo-rules";

export const soloGameSchema = z.enum(SOLO_GAMES);
export const soloTableSchema = z.enum(SOLO_TABLES);
export const plinkoRiskSchema = z.enum(PLINKO_RISKS);

/* -------------------------------- requests -------------------------------- */

/** The round the player was shown: a later one is never played by mistake. */
const roundSchema = z.number().int().min(1);

const betShape = {
	/** The limits of the table are checked by the service. */
	coins: z.number().int().min(1).max(1_000_000),
	round: roundSchema,
	table: soloTableSchema,
};

export const placeMinesBetSchema = z.strictObject({
	...betShape,
	mines: z.number().int().min(MINES_MIN).max(MINES_MAX),
});
export type PlaceMinesBetInput = z.infer<typeof placeMinesBetSchema>;

export const placePlinkoBetSchema = z.strictObject({
	...betShape,
	risk: plinkoRiskSchema,
});
export type PlacePlinkoBetInput = z.infer<typeof placePlinkoBetSchema>;

export const placeSlideBetSchema = z.strictObject({
	...betShape,
	/** In hundredths. */
	target: z.number().int().min(SLIDE_MIN_TARGET).max(SLIDE_MAX_TARGET),
});
export type PlaceSlideBetInput = z.infer<typeof placeSlideBetSchema>;

const tileSchema = z
	.number()
	.int()
	.min(0)
	.max(MINES_TILES - 1);

export const minesRevealSchema = z.strictObject({
	round: roundSchema,
	tile: tileSchema,
});
export type MinesRevealInput = z.infer<typeof minesRevealSchema>;

export const minesCashOutSchema = z.strictObject({ round: roundSchema });
export type MinesCashOutInput = z.infer<typeof minesCashOutSchema>;

export const soloVerifyQuerySchema = z.object({
	number: z.coerce.number().int().min(1),
});

/* -------------------------------- responses ------------------------------- */

export const soloStatusSchema = z.enum(["open", "settled", "refunded"]);

/** The viewer's next round: made before the bet, published with its hash. */
export const soloNextSchema = z.object({
	hash: z.string(),
	number: z.number(),
	publicSeed: z.string(),
});
export type SoloNext = z.infer<typeof soloNextSchema>;

const roundShape = {
	coins: z.number(),
	/** When the bet was placed. */
	createdAt: z.string(),
	hash: z.string(),
	number: z.number(),
	/** Lucky Coins the bet gave back, the bet included; 0 when it lost. */
	payout: z.number(),
	publicSeed: z.string(),
	settledAt: z.string().nullable(),
	status: soloStatusSchema,
	table: soloTableSchema,
};

export const minesRoundSchema = z.object({
	...roundShape,
	/** The gems found so far, in the order they were found. */
	gems: z.array(tileSchema),
	/** The mine that ended the round. */
	hit: tileSchema.nullable(),
	/** Where the mines were; null while the round is open. */
	layout: z.array(tileSchema).nullable(),
	mines: z.number(),
	/** What a cash-out pays now, or paid; 0 after a mine. */
	multiplier: z.number(),
});
export type MinesRound = z.infer<typeof minesRoundSchema>;

export const plinkoRoundSchema = z.object({
	...roundShape,
	/** What the slot paid. */
	multiplier: z.number(),
	/** One step for each row: 1 is right, 0 is left. */
	path: z.array(z.number().int().min(0).max(1)),
	risk: plinkoRiskSchema,
	slot: z.number(),
});
export type PlinkoRound = z.infer<typeof plinkoRoundSchema>;

export const slideRoundSchema = z.object({
	...roundShape,
	/** Where the reel stopped. */
	result: z.number(),
	target: z.number(),
});
export type SlideRound = z.infer<typeof slideRoundSchema>;

const viewOf = <T extends z.ZodType>(round: T) =>
	z.object({
		/** The viewer's last rounds that are over, newest first. */
		last: z.array(round),
		/** Null for a visitor, and while a round is open. */
		next: soloNextSchema.nullable(),
		/** The viewer's round that is still played; only Mines has one. */
		open: round.nullable(),
	});

export const minesViewSchema = viewOf(minesRoundSchema);
export type MinesView = z.infer<typeof minesViewSchema>;
export const plinkoViewSchema = viewOf(plinkoRoundSchema);
export type PlinkoView = z.infer<typeof plinkoViewSchema>;
export const slideViewSchema = viewOf(slideRoundSchema);
export type SlideView = z.infer<typeof slideViewSchema>;

const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** The rounds of everybody and the viewer's own have the same shape. */
export const minesRoundsSchema = pageOf(minesRoundSchema);
export const plinkoRoundsSchema = pageOf(plinkoRoundSchema);
export const slideRoundsSchema = pageOf(slideRoundSchema);

/**
 * One finished round, worked out again. `result` is the text in the hash: the
 * 25 tiles in their order (Mines), the twelve steps (Plinko) or the multiplier
 * in hundredths (Slide).
 */
export const soloVerificationSchema = z.object({
	computedHash: z.string(),
	computedResult: z.string(),
	game: soloGameSchema,
	hash: z.string(),
	/** Both the hash and the result come out of the seeds again. */
	matches: z.boolean(),
	/** The mines of the round; null in the other games. */
	mines: z.number().nullable(),
	number: z.number(),
	publicSeed: z.string(),
	result: z.string(),
	serverSeed: z.string(),
	settledAt: z.string(),
	table: soloTableSchema,
});
export type SoloVerification = z.infer<typeof soloVerificationSchema>;
