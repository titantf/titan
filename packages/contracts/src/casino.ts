/**
 * Casino wire contracts (`/api/casino/*`: hub, Break the Safe, lottery,
 * giveaways), shared by the API server and the web client.
 *
 * Money fields (`pot`, `price`) are integer cents; dates are ISO strings.
 * Mutations (safe attempts, ticket purchases, contributions, giveaway
 * create/join) are idempotent through the `Idempotency-Key` header. Histories
 * use cursor pagination (`CursorPage`, see ./pagination). Request limits come
 * from the server's `SAFE_RULES` / `LOTTERY_RULES` / `GIVEAWAY_RULES`.
 */
import { z } from "zod";

import type { PostGuild } from "./guild-social";
import { itemCopySchema } from "./item-copy";
import type { HistoryPlayer } from "./item-history";

export interface CasinoUser {
	avatar: string;
	id: string;
	name: string;
	nameColor: string;
	steamId: string;
}

export const casinoItemSchema = z.object({
	/** What the staked copy shows of itself (#1621). */
	...itemCopySchema.shape,
	colouredName: z.string().optional(),
	description: z.string(),
	/** A text item's own text and colour, as on `MarketItem`. */
	effect: z.string().nullable().optional(),
	id: z.string(),
	image: z.string(),
	/** The item itself (`id` is the staked copy), for its preview card. */
	itemId: z.string().optional(),
	name: z.string(),
	price: z.number(),
	quality: z.string(),
	type: z.string(),
});
export type CasinoItem = z.infer<typeof casinoItemSchema>;

/** `GET /api/casino/stake-items`: a page of the inventory items a casino game can take. */
export const casinoStakeItemsSchema = z.object({
	items: z.array(casinoItemSchema),
	nextCursor: z.string().nullable(),
	/** How many match in all; sent with the first page. */
	total: z.number().int().optional(),
});

/** `GET /api/casino/stake-items/all`: all that match, copies that look the same once with the ids of all of them. */
export const casinoStakeGroupsSchema = z.object({
	groups: z.array(
		z.object({
			ids: z.array(z.string()),
			item: casinoItemSchema,
			/** The number of each copy of `ids`; absent when none of them has one. */
			serials: z.array(z.number().int().nullable()).optional(),
		})
	),
	/** How many match in all; more than the ids sent when a giveaway cannot hold them. */
	total: z.number().int(),
});
export type CasinoStakeGroups = z.infer<typeof casinoStakeGroupsSchema>;

export interface SafeInfo {
	attemptCount: number;
	/** One-off prize staff put on it, paid with the pot (cents); 0 for none. */
	bonus: number;
	endedAt: string | null;
	hash: string;
	id: string;
	number: number;
	pot: number;
	publicSeed: string;
	startedAt: string;
	status: "active" | "unlocked" | "exploded";
}

export interface SafeRules {
	attemptCost: number;
	basePot: number;
	explodeAt: number;
	failIncrement: number;
}

export interface SafeView {
	chance: number;
	lastAttemptId: string | null;
	luckycoins: number | null;
	myAttempts: number;
	previous:
		| (SafeInfo & { durationSec: number | null; winner: CasinoUser | null })
		| null;
	rules: SafeRules;
	safe: SafeInfo;
	triedCodes: number[];
}

export interface SafeAttempt {
	code: number;
	createdAt: string;
	id: string;
	user: CasinoUser | null;
}

export interface SafeHistoryItem extends SafeInfo {
	code: number;
	durationSec: number | null;
	serverSeed: string;
	winner: CasinoUser | null;
}

export type TryCodeResult =
	| { result: "failed"; pot: number; exploded: boolean; luckycoins: number }
	| {
			result: "unlocked";
			pot: number;
			safeNumber: number;
			luckycoins: number;
			message: string;
	  };

/** Most credits (cents) staff can put on a safe as a bonus: what a pot can hold. */
export const SAFE_BONUS_MAX = 5_000_000;

/** Most codes one batch try (`POST /api/casino/safe/try-batch`) takes. */
export const SAFE_BATCH_MAX = 100;

/**
 * Why a batch ended before its last requested code: `won` (a code opened the
 * safe), `exploded` (the safe blew up), `balance` (out of lucky coins) or
 * `codes` (no untried codes left). `null`: every requested code was tried.
 */
export const SAFE_BATCH_STOPS = [
	"won",
	"exploded",
	"balance",
	"codes",
] as const;

/** POST /api/casino/safe/try-batch: one batch of codes, each a normal try. */
export const safeBatchResultSchema = z.object({
	/** The bonus won with the pot (cents); older saved results have none. */
	bonus: z.number().int().optional(),
	/** Codes tried, in order; a winning code is the last one. */
	codes: z.array(z.number().int()),
	exploded: z.boolean(),
	/** The saved result of this batch (bulk-jobs.ts): `GET /api/bulk-jobs/:id`. */
	jobId: z.string().nullable(),
	/** Lucky coins left after the batch. */
	luckycoins: z.number().int(),
	/** One line for the player ("None of the 10 codes worked."). */
	message: z.string(),
	/** The pot after the batch (cents); the prize when the safe opened. */
	pot: z.number().int(),
	/** How many codes the player asked for. */
	requested: z.number().int(),
	result: z.enum(["unlocked", "failed"]),
	safeNumber: z.number().int(),
	/** Lucky coins spent (attempt cost × codes tried). */
	spent: z.number().int(),
	stop: z.enum(SAFE_BATCH_STOPS).nullable(),
	winningCode: z.number().int().nullable(),
});
export type SafeBatchResult = z.infer<typeof safeBatchResultSchema>;
export type SafeBatchStop = (typeof SAFE_BATCH_STOPS)[number];

/** Most tickets one lottery auto buy (`POST /api/casino/lottery/:id/tickets/random`) buys. */
export const LOTTERY_BATCH_MAX = 1000;

/**
 * Why an auto buy got fewer tickets than asked: `balance` (out of lucky
 * coins) or `tickets` (no free numbers left). `null`: every ticket asked for.
 */
export const LOTTERY_BATCH_STOPS = ["balance", "tickets"] as const;

/** POST /api/casino/lottery/:id/tickets/random (#1226): N random free tickets, each a normal ticket. */
export const lotteryBatchResultSchema = z.object({
	/** The saved result of this batch (bulk-jobs.ts): `GET /api/bulk-jobs/:id`. */
	jobId: z.string().nullable(),
	/** Lucky coins left after the batch. */
	luckycoins: z.number().int(),
	/** One line for the player ("Bought 50 random tickets for 50 lucky coins."). */
	message: z.string(),
	/** The player's tickets in this lottery after the batch. */
	myTickets: z.number().int(),
	/** How many tickets the player asked for. */
	requested: z.number().int(),
	/** Lucky coins spent (ticket cost × tickets bought). */
	spent: z.number().int(),
	stop: z.enum(LOTTERY_BATCH_STOPS).nullable(),
	/** All tickets in this lottery after the batch. */
	ticketCount: z.number().int(),
	/** The ticket numbers bought, lowest first. */
	tickets: z.array(z.number().int()),
});
export type LotteryBatchResult = z.infer<typeof lotteryBatchResultSchema>;
export type LotteryBatchStop = (typeof LOTTERY_BATCH_STOPS)[number];

export interface SafeVerify {
	code?: number;
	ended?: boolean;
	endedAt?: string | null;
	found: boolean;
	hash?: string;
	number?: number;
	pot?: number;
	publicSeed?: string;
	recomputedHash?: string;
	serverSeed?: string;
	startedAt?: string;
	status?: string;
	valid?: boolean;
	winner?: CasinoUser | null;
}

export interface LotteryInfo {
	clientSeed: string;
	drawAt: string;
	endedAt: string | null;
	id: string;
	itemCount: number;
	number: number;
	pot: number;
	serverSeedHash: string;
	startedAt: string;
	status: "open" | "drawn";
	ticketCount: number;
}

export interface TicketStatus {
	mine: boolean;
	ticket: number;
}

export interface LotteryView {
	chance: number;
	grid: { end: number; start: number; taken: TicketStatus[] };
	items: CasinoItem[];
	lottery: LotteryInfo;
	luckycoins: number | null;
	myTickets: number;
	rules: {
		gridSize: number;
		maxBatch: number;
		/** Items one contribution can hold. */
		maxItems: number;
		maxTicket: number;
	};
}

export interface BuyTicketsResult {
	luckycoins: number;
	purchased: number[];
	taken: number[];
}

export interface LotteryHistoryItem extends LotteryInfo {
	items: CasinoItem[];
	/** The viewer won it. */
	mine: boolean;
	rolledOver: boolean;
	serverSeed: string | null;
	/** "A private player" without a link when the viewer may not see who. */
	winner: HistoryPlayer | null;
	winningTicket: number | null;
}

export interface LotteryVerify {
	clientSeed?: string;
	ended?: boolean;
	found: boolean;
	number?: number;
	pot?: number;
	serverSeed?: string;
	serverSeedHash?: string;
	ticketCount?: number;
	valid?: boolean;
	winner?: HistoryPlayer | null;
	winningIndex?: number | null;
	winningTicket?: number | null;
}

export interface GiveawayRow {
	/**
	 * Guild only: when the viewer, new in the guild, can enter. Absent once they
	 * can, and on a giveaway for everyone.
	 */
	canEnterAt?: string;
	/** Comments on its page (#1636). */
	commentCount: number;
	endedAt: string | null;
	endsAt: string;
	/** The viewer is in it. Only on the active list, for a signed-in player. */
	entered?: boolean;
	entryCount: number;
	/** Its items are from the prize pool of the guild (#6339). */
	fromPool?: boolean;
	/** The guild whose members alone see and enter it (#6337). Absent: everyone. */
	guild?: Pick<PostGuild, "color" | "name" | "tag">;
	host: CasinoUser | null;
	id: string;
	/** The viewer hosts it. Sent with `entered`. */
	isHost?: boolean;
	items: CasinoItem[];
	maxEntries: number;
	number: number;
	pot: number;
	/** Nobody won: the items went back to the host, or to the prize pool. */
	returnedToHost: boolean;
	startedAt: string;
	status: "active" | "ended";
	title: string;
	winner: CasinoUser | null;
}

export interface GiveawayDetail extends GiveawayRow {
	clientSeed: string;
	entered: boolean;
	isHost: boolean;
	messageHtml: string;
	/** The feed post that carries its comments (#467); null without one. */
	postId: string | null;
	/** A guild-only one opened by staff outside the guild: look, not enter. */
	readOnly?: boolean;
	seedValid: boolean | null;
	serverSeed: string | null;
	serverSeedHash: string;
}

export interface GiveawayOptions {
	lengths: number[];
	maxEntries: number;
	maxItems: number;
	maxMessage: number;
	maxTitle: number;
	pageSize: number;
}

export interface CasinoLeaderboardRow {
	coinflipLosses: number;
	coinflipWins: number;
	giveawaysWon: number;
	jackpotWins: number;
	lotteriesWon: number;
	rank: number;
	safesOpened: number;
	score: number;
	user: CasinoUser & { country: string };
	/** All arcade wins added up; the board ranks by it. */
	wins: number;
}

export interface ContributeResult {
	items: number;
	pot: number;
	sum: number;
}

export interface CreateGiveawayResult {
	id: string;
	number: number;
	pot: number;
}

export interface JoinGiveawayResult {
	drawn: boolean;
	entryCount: number;
	won: boolean;
}

export interface GiveawayEntry {
	createdAt: string;
	id: string;
	user: CasinoUser | null;
}

export interface GiveawayStatus {
	endsAt: string;
	entryCount: number;
	id: string;
	status: "active" | "ended";
}
