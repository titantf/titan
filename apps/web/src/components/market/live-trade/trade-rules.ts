// The rules of a live trade: its states, its time limits, the actions and
// who may take them. Part of the state machine (see trade-machine.ts).
import type { Offer, Seat } from "./types";

/** An invite nobody answers ends after this long. */
export const INVITE_TTL_MS = 60_000;
/** Final review: Confirm stays locked this long after both pressed Ready. */
export const REVIEW_COUNTDOWN_MS = 5000;
/** A player who left or lost connection has this long to come back. */
export const GONE_GRACE_MS = 60_000;
/** A table nobody touches (no change, no message) closes after this long. */
export const IDLE_TIMEOUT_MS = 10 * 60_000;
/** Items per side. Small on purpose: the whole table stays on screen. */
export const LIVE_TRADE_MAX_ITEMS = 24;

export type Phase = "invited" | "open" | "review" | "completed" | "ended";
export type EndReason =
	| "declined"
	| "invite_expired"
	| "cancelled"
	| "gone"
	| "timed_out"
	| "item_unavailable";
export type Presence = "here" | "picking" | "typing" | "away" | "gone";

export interface SideState extends Offer {
	confirmed: boolean;
	/** When the player left or lost connection (the grace period runs). */
	goneAt: number | null;
	presence: Presence;
	ready: boolean;
	/** The OTHER side's offer as it was when this seat last pressed Ready. */
	sawAtReady: Offer | null;
}

export type TradeEvent = { at: number; id: number; seat: Seat | null } & (
	| { kind: "item_added" | "item_removed" | "item_unavailable"; itemId: string }
	| { kind: "credits" | "gems"; from: number; to: number }
	| { kind: "joined" | "ready" | "unready" | "confirmed" | "gone" | "back" }
	| { kind: "ready_cleared"; wasReady: Seat[] }
);
export type TradeEventBody = TradeEvent extends infer E
	? E extends TradeEvent
		? Omit<E, "at" | "id">
		: never
	: never;

export interface TradeState {
	createdAt: number;
	end: { by: Seat | null; itemId?: string; reason: EndReason } | null;
	endedAt: number | null;
	/** Append-only record of what happened at the table, oldest first. */
	events: TradeEvent[];
	/** Last change, Ready, Confirm or message: the idle clock starts here. */
	lastActivityAt: number;
	phase: Phase;
	/** When both were ready and the final review began. */
	reviewAt: number | null;
	sides: Record<Seat, SideState>;
	/** Grows with every change of either offer. Ready and Confirm name it. */
	version: number;
}

export type TradeAction =
	| { seat: Seat; type: "accept" | "decline" }
	| { seat: Seat; type: "cancel" | "unready" }
	/** Ready and Confirm name the table version the player saw. */
	| { seat: Seat; type: "ready"; version: number }
	| { seat: Seat; type: "confirm"; version: number }
	| { itemId: string; seat: Seat; type: "add_item" | "remove_item" }
	| { amount: number; seat: Seat; type: "set_credits" | "set_gems" }
	| { presence: Exclude<Presence, "gone">; seat: Seat; type: "presence" }
	/** A chat message was sent: it only resets the idle clock. */
	| { seat: Seat; type: "activity" }
	/** System: the connection of `seat` dropped, or came back. */
	| { seat: Seat; type: "disconnect" | "reconnect" }
	/** System: an item on the table left its owner's inventory. */
	| { itemId: string; type: "item_unavailable" }
	/** System: time passed (invite expiry, grace period, idle timeout). */
	| { type: "tick" };

/** What a player's own client sends: the server adds the seat and checks the version. */
export type ViewerAction =
	| { type: "accept" | "decline" | "cancel" | "unready" }
	| { type: "ready" }
	| { type: "confirm" }
	| { itemId: string; type: "add_item" | "remove_item" }
	| { amount: number; type: "set_credits" | "set_gems" }
	| { presence: Exclude<Presence, "gone">; type: "presence" };

/** `action` as the machine takes it, from `seat` at table `version`. */
export function seated(
	action: ViewerAction,
	seat: Seat,
	version: number
): TradeAction {
	return action.type === "ready" || action.type === "confirm"
		? { seat, type: action.type, version }
		: { ...action, seat };
}

export type TradeError =
	| "wrong_phase"
	| "not_allowed"
	| "not_owner"
	| "not_tradable"
	| "already_on_table"
	| "not_on_table"
	| "side_full"
	| "bad_amount"
	| "not_enough_credits"
	| "not_enough_gems"
	| "empty_trade"
	| "stale_version"
	| "countdown_running"
	| "already_done";

/** What the rules need to know about the two inventories and balances. */
export interface TradeContext {
	balances: Record<Seat, { credits: number; gems: number }>;
	/** Every item either player could put down, by inventory item id. */
	items: Record<string, { owner: Seat; tradable: boolean } | undefined>;
}

export type TradeResult =
	| { ok: true; state: TradeState }
	| { error: TradeError; ok: false };

const side = (): SideState => ({
	confirmed: false,
	credits: 0,
	gems: 0,
	goneAt: null,
	items: [],
	presence: "here",
	ready: false,
	sawAtReady: null,
});

/** RED invites BLU. Nothing is on the table and nothing is held. */
export const createTrade = (now: number): TradeState => ({
	createdAt: now,
	end: null,
	endedAt: null,
	events: [],
	lastActivityAt: now,
	phase: "invited",
	reviewAt: null,
	sides: { blu: side(), red: side() },
	version: 0,
});

export const offerOf = (s: Offer): Offer => ({
	credits: s.credits,
	gems: s.gems,
	items: [...s.items],
});

const isEmpty = (o: Offer) =>
	o.items.length === 0 && o.credits <= 0 && o.gems <= 0;

/** True when neither side has put anything down: there is nothing to trade. */
export const isEmptyTrade = (state: TradeState): boolean =>
	isEmpty(state.sides.red) && isEmpty(state.sides.blu);

export const isLive = (state: TradeState): boolean =>
	state.phase === "open" || state.phase === "review";

/** Milliseconds until Confirm unlocks (0 when it is open, or not in review). */
export const confirmOpensIn = (state: TradeState, now: number): number =>
	state.phase === "review" && state.reviewAt !== null
		? Math.max(0, state.reviewAt + REVIEW_COUNTDOWN_MS - now)
		: 0;

/** Milliseconds a gone player has left to come back, null when they are here. */
export function graceLeft(
	state: TradeState,
	seat: Seat,
	now: number
): number | null {
	const { goneAt } = state.sides[seat];
	return goneAt === null ? null : Math.max(0, goneAt + GONE_GRACE_MS - now);
}

export const inviteLeft = (state: TradeState, now: number): number =>
	Math.max(0, state.createdAt + INVITE_TTL_MS - now);

export const idleLeft = (state: TradeState, now: number): number =>
	Math.max(0, state.lastActivityAt + IDLE_TIMEOUT_MS - now);

/** What `seat` may do right now. The buttons and the reducer share it. */
export function allowed(state: TradeState, seat: Seat, now: number) {
	const live = isLive(state);
	const me = state.sides[seat];
	const here = me.presence !== "gone";
	return {
		accept: state.phase === "invited" && seat === "blu",
		cancel: state.phase === "invited" || live,
		confirm:
			state.phase === "review" &&
			here &&
			!me.confirmed &&
			confirmOpensIn(state, now) === 0,
		decline: state.phase === "invited" && seat === "blu",
		/** Changing your own side, in review too (it sends both back). */
		edit: live && here,
		ready: state.phase === "open" && here && !me.ready && !isEmptyTrade(state),
		unready: live && me.ready,
	};
}
