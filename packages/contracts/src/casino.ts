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

export interface CasinoUser {
	avatar: string;
	id: string;
	name: string;
	nameColor: string;
	steamId: string;
}

export const casinoItemSchema = z.object({
	description: z.string(),
	id: z.string(),
	image: z.string(),
	name: z.string(),
	price: z.number(),
	quality: z.string(),
	type: z.string(),
});
export type CasinoItem = z.infer<typeof casinoItemSchema>;

/** `GET /api/casino/stake-items`: the inventory items a casino game can take. */
export const casinoStakeItemsSchema = z.object({
	items: z.array(casinoItemSchema),
});

export interface SafeInfo {
	attemptCount: number;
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
	rules: { gridSize: number; maxBatch: number; maxTicket: number };
}

export interface BuyTicketsResult {
	luckycoins: number;
	purchased: number[];
	taken: number[];
}

export interface LotteryHistoryItem extends LotteryInfo {
	items: CasinoItem[];
	rolledOver: boolean;
	serverSeed: string | null;
	winner: CasinoUser | null;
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
	winner?: CasinoUser | null;
	winningIndex?: number | null;
	winningTicket?: number | null;
}

export interface GiveawayRow {
	endedAt: string | null;
	endsAt: string;
	entryCount: number;
	host: CasinoUser | null;
	id: string;
	items: CasinoItem[];
	maxEntries: number;
	number: number;
	pot: number;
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
}

export interface CasinoOverview {
	giveaways: { active: number; pot: number };
	lottery: { drawAt: string; number: number; pot: number; ticketCount: number };
	safe: {
		attemptCount: number;
		number: number;
		pot: number;
		startedAt: string;
	};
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
