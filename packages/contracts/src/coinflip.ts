/**
 * Coinflip + Super Jackpot wire contracts (`/api/coinflip/*`), shared by the
 * API server and the web client.
 *
 * Money is integer cents. Every mutation (create, join, cancel, deposit) is
 * idempotent through the `Idempotency-Key` header (see ./idempotency).
 * Histories use cursor pagination (`CursorPage`, see ./pagination).
 */
import { z } from "zod";

/* -------------------------------- requests -------------------------------- */

/** Max items per coinflip side. */
export const COINFLIP_MAX_ITEMS = 100;
/** Max items per jackpot deposit (legacy "max"). */
export const JACKPOT_MAX_DEPOSIT_ITEMS = 50;

/** An inventory row of the player (the server takes it out of the inventory while the game holds it). */
const stakeItemId = z.string().regex(/^[a-f0-9]{24}$/iu, "Invalid id");

export const coinflipSideSchema = z.union([z.literal(1), z.literal(2)]);
export type Side = z.infer<typeof coinflipSideSchema>;

export const createCoinflipSchema = z.object({
	items: z.array(stakeItemId).min(1).max(COINFLIP_MAX_ITEMS),
	side: coinflipSideSchema,
});
export type CreateCoinflipInput = z.infer<typeof createCoinflipSchema>;

export const joinCoinflipSchema = z.object({
	items: z.array(stakeItemId).min(1).max(COINFLIP_MAX_ITEMS),
});
export type JoinCoinflipInput = z.infer<typeof joinCoinflipSchema>;

export const jackpotDepositSchema = z.object({
	items: z.array(stakeItemId).min(1).max(JACKPOT_MAX_DEPOSIT_ITEMS),
});
export type JackpotDepositInput = z.infer<typeof jackpotDepositSchema>;

export const quoteStakeItemsSchema = z.object({
	ids: z.array(stakeItemId).min(1).max(200),
});

/* -------------------------------- responses ------------------------------- */

export interface PlayerCard {
	avatar: string;
	name: string;
	nameColor: string;
	steamId: string;
	userId: string;
}

export const itemViewSchema = z.object({
	description: z.string(),
	id: z.string(),
	image: z.string(),
	name: z.string(),
	/** Cents. */
	price: z.number(),
	quality: z.string(),
});
export type ItemView = z.infer<typeof itemViewSchema>;

export interface CoinflipSummary {
	createdAt: string;
	ended: boolean;
	endedAt: string | null;
	hash: string;
	host: PlayerCard | null;
	hostItems: ItemView[];
	hostSide: Side;
	hostSum: number;
	id: string;
	joinRange: { min: number; max: number };
	number: number;
	participant: PlayerCard | null;
	participantSide: Side;
	participantSum: number;
	total: number;
	winner: PlayerCard | null;
	/** Revealed only once ended. */
	winningSide: Side | null;
}

export interface CoinflipDetail extends CoinflipSummary {
	participantItems: ItemView[];
	publicSeed: string;
	/** Revealed only once ended. */
	serverSeed: string | null;
}

export interface CoinflipLobby {
	latest: number;
	open: CoinflipSummary[];
	recent: CoinflipSummary[];
}

export interface CoinflipStatus {
	ended: boolean;
	number: number;
	winnerSteamId: string | null;
	winningSide: Side | null;
}

export interface CoinflipVerification {
	computedHash: string;
	createdAt: string;
	endedAt: string | null;
	hash: string;
	matches: boolean;
	number: number;
	publicSeed: string;
	serverSeed: string;
	total: number;
	win: Side;
	winner: PlayerCard | null;
	winningSideName: string;
}

export interface CreateCoinflipResult {
	hostSum: number;
	id: string;
	number: number;
}

export interface JoinResult {
	number: number;
	participantSum: number;
	serverSeed: string;
	win: Side;
	winnerId: string;
	won: boolean;
}

export interface CancelCoinflipResult {
	number: number;
	/** Items returned to the host's inventory. */
	returned: number;
}

/** An inventory item the player can put into a game. */
export type StakeItemOption = ItemView;

/** `GET /api/coinflip/stake-items`: what the stake picker offers. */
export const stakeItemsSchema = z.object({ items: z.array(itemViewSchema) });

/** `POST /api/coinflip/stake-items/quote`: the rows still there and their value in cents. */
export const quoteResultSchema = z.object({
	available: z.array(z.string()),
	total: z.number(),
});
export type QuoteResult = z.infer<typeof quoteResultSchema>;

export interface JackpotParticipant {
	chance: number;
	deposit: number;
	firstDepositAt: string;
	items: ItemView[];
	player: PlayerCard | null;
	tickets: { from: number; to: number };
}

export interface JackpotRound {
	createdAt: string;
	/** When the round will be drawn (null until 2 players joined). */
	drawAt: string | null;
	ended: boolean;
	endedAt: string | null;
	hash: string;
	itemCount: number;
	latestItemId: string | null;
	maxItems: number;
	/** Legacy countdown target (next half hour + 60 s) when drawAt is not set yet. */
	nextDrawAt: string;
	/** Newest deposit first. */
	participants: JackpotParticipant[];
	publicSeed: string;
	round: number;
	sum: number;
	winner: PlayerCard | null;
	winnerChance: number | null;
	winningTicket: number | null;
}

export interface JackpotViewer {
	chance: number;
	deposit: number;
	entered: boolean;
}

export interface JackpotCurrent {
	round: JackpotRound;
	viewer: JackpotViewer | null;
}

export interface JackpotRoundUpdates {
	items: (ItemView & { player: PlayerCard | null; createdAt: string })[];
	round: JackpotRound;
	viewer: JackpotViewer | null;
}

export interface JackpotResult {
	chance: number;
	ended: boolean;
	message: string | null;
	round: number;
	sum: number;
	winner: PlayerCard | null;
	youWon: boolean;
}

export interface JackpotDrawResult {
	chance: number;
	round: number;
	sum: number;
	winnerId: string;
}

export interface JackpotDepositResult {
	deposit: number;
	resolved: JackpotDrawResult | null;
	round: number;
}

export interface JackpotVerification {
	computedHash: string;
	createdAt: string;
	endedAt: string | null;
	hash: string;
	matches: boolean;
	publicSeed: string;
	round: number;
	serverSeed: string;
	sum: number;
	winner: PlayerCard | null;
	winningFactor: string;
	winningTicket: number;
}
