// The rules of a live trade: its states, its time limits, the actions and
// who may take them. Part of the state machine (see live-trade-machine.ts).
// No zod here: the browser loads these rules to draw the table.
import { CREDITS_FOR_GEMS_MESSAGE } from "./market-limits";

/**
 * A seat at the table, named after its team colour: RED sent the invite,
 * BLU was invited. Both players see the same colour for the same person.
 */
export type Seat = "red" | "blu";

export const SEATS: readonly Seat[] = ["red", "blu"];

export const otherSeat = (seat: Seat): Seat => (seat === "red" ? "blu" : "red");

/** What one side has on the table. Credits are integer cents. */
export interface Offer {
	credits: number;
	gems: number;
	/** Inventory item ids, in the order they were put down. */
	items: string[];
}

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
/** The table remembers this many of its newest events. */
export const LIVE_TRADE_MAX_EVENTS = 400;
/** Characters of one chat line at the table. */
export const LIVE_TRADE_CHAT_MAX = 300;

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
	| {
			kind: "item_added" | "item_changed" | "item_removed" | "item_unavailable";
			itemId: string;
	  }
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
	/** What happened at the table, oldest first (the newest LIVE_TRADE_MAX_EVENTS). */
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
	/** System: its owner changed an item on the table (paint, kills, a wrap). */
	| { itemId: string; type: "item_changed" }
	/** System: what `seat` can spend now. An amount on the table above that is taken off. */
	| { credits: number; gems: number; seat: Seat; type: "balance" }
	/** System: the trade tax is another one now, so both must look again. */
	| { type: "terms_changed" }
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
	| "credits_for_gems"
	| "already_done";

/** What the player reads when the table refuses a press. */
export const TRADE_ERROR_TEXT: Record<TradeError, string> = {
	already_done: "That is already done.",
	already_on_table: "That item is already on the table.",
	bad_amount: "Enter a whole amount, zero or more.",
	countdown_running: "Confirm is still locked. Read both sides first.",
	credits_for_gems: CREDITS_FOR_GEMS_MESSAGE,
	empty_trade: "Put an item, credits or gems on the table first.",
	not_allowed: "You can't do that right now.",
	not_enough_credits: "You don't have that many credits.",
	not_enough_gems: "You don't have that many gems.",
	not_on_table: "That item is not on your side.",
	not_owner: "That item is not in your inventory.",
	not_tradable: "That item can't be traded.",
	side_full: `A side holds ${LIVE_TRADE_MAX_ITEMS} items at most.`,
	stale_version: "The table just changed. Look again, then press it once more.",
	wrong_phase: "The trade has moved on. That is not possible anymore.",
};

/** What the rules need to know about the two inventories and balances. */
export interface TradeContext {
	balances: Record<Seat, { credits: number; gems: number }>;
	/** Every item either player could put down, by inventory item id. */
	items: Record<string, { owner: Seat; tradable: boolean } | undefined>;
}

export type TradeResult =
	{ ok: true; state: TradeState } | { error: TradeError; ok: false };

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
