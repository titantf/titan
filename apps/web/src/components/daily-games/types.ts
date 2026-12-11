// Data shapes of Daily Games: what the server sends and what the browser may
// send back. Proposed for Engineering; move them to `@hype/contracts` when the
// routes land. The browser only ever sends a choice (a game, a crate, a call,
// a locker). Boards arrive with everything unknown left out, and the result
// and the rewards arrive only after the last choice.
import type { LockerMatchBoard, LockerMatchMove } from "./rules/locker-match";
import type { PayloadPushBoard, PayloadPushMove } from "./rules/payload-push";
import type { SupplyDropBoard, SupplyDropMove } from "./rules/supply-drop";

export const GAME_IDS = [
	"supply-drop",
	"payload-push",
	"locker-match",
] as const;
export type GameId = (typeof GAME_IDS)[number];

/** An item a play or the weekly bonus can give (lands in the inventory). */
export interface RewardItem {
	id: string;
	/** Legacy asset path, e.g. "images/items/exppacks/small.png". */
	image: string;
	name: string;
	quality: string;
	type: string;
}

export type Reward =
	| { amount: number; kind: "gems" }
	| { amount: number; kind: "xp" }
	| { item: RewardItem; kind: "item" };

/** The end of one play. `outcome` is the game's own scale (see rewards.ts). */
export interface PlayResult {
	outcome: number;
	rewards: Reward[];
}

interface PlayBase {
	done: boolean;
	id: string;
	/** Set once `done`: the server has paid these out. */
	result: PlayResult | null;
}

/** One play as the browser sees it. */
export type PlayView =
	| (PlayBase & { board: SupplyDropBoard; game: "supply-drop" })
	| (PlayBase & { board: PayloadPushBoard; game: "payload-push" })
	| (PlayBase & { board: LockerMatchBoard; game: "locker-match" });

/** `POST …/plays/:id/moves` body: the one thing the browser decides. */
export type GameMove = SupplyDropMove | PayloadPushMove | LockerMatchMove;

export interface GameToday {
	id: GameId;
	/** The finished play of today, or null when not played yet. */
	playedToday: PlayResult | null;
}

export interface DailyWeek {
	/** What the 7th stamp pays, fixed part. */
	bonus: Reward[];
	/** The 7th stamp also rolls for a cosmetic: once in this many weeks. */
	bonusCosmeticOneIn: number;
	/** Weeks finished before this one. */
	completed: number;
	/** Slots on the card (7). */
	size: number;
	/** Day keys ("2026-11-30") of the stamped days, oldest first. */
	stamps: string[];
}

/** `GET /api/arcade/daily` for a signed-in player. */
export interface DailyGamesState {
	/** After the last payout. Gems and XP as the rest of the site counts them. */
	balances: { gems: number; xp: number };
	/** Today's coin was claimed. */
	claimedToday: boolean;
	/** Daily coins in the pocket. One coin is one play. */
	coins: number;
	/** Claimed days in a row. For show: a missed day costs nothing else. */
	daysInRow: number;
	games: GameToday[];
	/** The pocket holds this many coins (3). */
	maxCoins: number;
	/** Days without a claim since the last one. 0 once today is claimed. */
	missedDays: number;
	/** ISO time of the next daily reset. */
	nextResetAt: string;
	/** A play that was started and not finished: the stage reopens on it. */
	openPlay: PlayView | null;
	week: DailyWeek;
}

/** `POST …/claim` → the new state, and the weekly bonus when it was due. */
export interface ClaimResponse {
	state: DailyGamesState;
	weeklyBonus: Reward[] | null;
}

/** `POST …/plays` (body `{ game }`) and `POST …/plays/:id/moves`. */
export interface PlayResponse {
	play: PlayView;
	state: DailyGamesState;
}
