// The steps a player takes at the table: put down, take off, Ready, step
// back, Confirm. Each returns the new state or the reason it was refused.
// Part of the state machine (trade-machine.ts applies them).
import type {
	EndReason,
	SideState,
	TradeAction,
	TradeContext,
	TradeError,
	TradeEvent,
	TradeEventBody,
	TradeResult,
	TradeState,
} from "./trade-rules";
import {
	allowed,
	confirmOpensIn,
	isEmptyTrade,
	isLive,
	LIVE_TRADE_MAX_ITEMS,
	offerOf,
} from "./trade-rules";
import type { Seat } from "./types";
import { otherSeat, SEATS } from "./types";

export const ok = (state: TradeState): TradeResult => ({ ok: true, state });
export const fail = (error: TradeError): TradeResult => ({ error, ok: false });

export const push = (
	state: TradeState,
	now: number,
	event: TradeEventBody
): TradeState => ({
	...state,
	events: [
		...state.events,
		{ ...event, at: now, id: state.events.length + 1 } as TradeEvent,
	],
});

export const withSide = (
	state: TradeState,
	seat: Seat,
	patch: Partial<SideState>
): TradeState => ({
	...state,
	sides: { ...state.sides, [seat]: { ...state.sides[seat], ...patch } },
});

export const endTrade = (
	state: TradeState,
	now: number,
	reason: EndReason,
	by: Seat | null,
	itemId?: string
): TradeState => ({
	...state,
	end: { by, itemId, reason },
	endedAt: now,
	phase: "ended",
	reviewAt: null,
});

/**
 * The scam protection: ANY change of either offer takes Ready and Confirm
 * away from BOTH players and sends a final review back to the open table.
 * `sawAtReady` is kept, so the view can show what changed since.
 */
export function offerChanged(
	state: TradeState,
	now: number,
	by: Seat | null
): TradeState {
	const wasReady = SEATS.filter((s) => state.sides[s].ready);
	let next: TradeState = {
		...state,
		lastActivityAt: now,
		phase: "open",
		reviewAt: null,
		version: state.version + 1,
	};
	for (const s of SEATS) {
		next = withSide(next, s, { confirmed: false, ready: false });
	}
	return wasReady.length > 0
		? push(next, now, { kind: "ready_cleared", seat: by, wasReady })
		: next;
}

export function changeItem(
	state: TradeState,
	action: Extract<TradeAction, { type: "add_item" | "remove_item" }>,
	now: number,
	ctx: TradeContext
): TradeResult {
	const { seat, itemId } = action;
	if (!allowed(state, seat, now).edit) {
		return fail("wrong_phase");
	}
	const mine = state.sides[seat];
	const on = mine.items.includes(itemId);
	if (action.type === "remove_item") {
		if (!on) {
			return fail("not_on_table");
		}
		const next = withSide(state, seat, {
			items: mine.items.filter((id) => id !== itemId),
		});
		const logged = push(next, now, { itemId, kind: "item_removed", seat });
		return ok(offerChanged(logged, now, seat));
	}
	const info = ctx.items[itemId];
	if (info?.owner !== seat) {
		return fail("not_owner");
	}
	if (!info.tradable) {
		return fail("not_tradable");
	}
	if (on) {
		return fail("already_on_table");
	}
	if (mine.items.length >= LIVE_TRADE_MAX_ITEMS) {
		return fail("side_full");
	}
	const next = withSide(state, seat, { items: [...mine.items, itemId] });
	const logged = push(next, now, { itemId, kind: "item_added", seat });
	return ok(offerChanged(logged, now, seat));
}

export function changeAmount(
	state: TradeState,
	action: Extract<TradeAction, { type: "set_credits" | "set_gems" }>,
	now: number,
	ctx: TradeContext
): TradeResult {
	const { seat, amount } = action;
	if (!allowed(state, seat, now).edit) {
		return fail("wrong_phase");
	}
	if (!Number.isInteger(amount) || amount < 0) {
		return fail("bad_amount");
	}
	const kind = action.type === "set_credits" ? "credits" : "gems";
	if (amount > ctx.balances[seat][kind]) {
		return fail(kind === "credits" ? "not_enough_credits" : "not_enough_gems");
	}
	const from = state.sides[seat][kind];
	if (from === amount) {
		return ok(state);
	}
	const next = withSide(state, seat, { [kind]: amount });
	const logged = push(next, now, { from, kind, seat, to: amount });
	return ok(offerChanged(logged, now, seat));
}

export function ready(
	state: TradeState,
	action: Extract<TradeAction, { type: "ready" }>,
	now: number
): TradeResult {
	const { seat } = action;
	if (state.phase !== "open") {
		return fail("wrong_phase");
	}
	if (state.sides[seat].ready) {
		return fail("already_done");
	}
	if (state.sides[seat].presence === "gone") {
		return fail("not_allowed");
	}
	if (isEmptyTrade(state)) {
		return fail("empty_trade");
	}
	// Ready is given to the table the player saw, not to a newer one.
	if (action.version !== state.version) {
		return fail("stale_version");
	}
	let next = withSide(state, seat, {
		ready: true,
		sawAtReady: offerOf(state.sides[otherSeat(seat)]),
	});
	next = push({ ...next, lastActivityAt: now }, now, { kind: "ready", seat });
	if (next.sides[otherSeat(seat)].ready) {
		next = { ...next, phase: "review", reviewAt: now };
	}
	return ok(next);
}

export function unready(
	state: TradeState,
	seat: Seat,
	now: number
): TradeResult {
	if (!allowed(state, seat, now).unready) {
		return fail(isLive(state) ? "already_done" : "wrong_phase");
	}
	// Stepping back changes no offer: only this seat's Ready goes, but a
	// final review is over and nobody stays confirmed.
	let next = withSide(state, seat, { confirmed: false, ready: false });
	next = withSide(next, otherSeat(seat), { confirmed: false });
	next = { ...next, phase: "open", reviewAt: null };
	return ok(push(next, now, { kind: "unready", seat }));
}

export function confirm(
	state: TradeState,
	action: Extract<TradeAction, { type: "confirm" }>,
	now: number
): TradeResult {
	const { seat } = action;
	if (state.phase !== "review") {
		return fail("wrong_phase");
	}
	if (state.sides[seat].confirmed) {
		return fail("already_done");
	}
	if (action.version !== state.version) {
		return fail("stale_version");
	}
	if (confirmOpensIn(state, now) > 0) {
		return fail("countdown_running");
	}
	if (state.sides[seat].presence === "gone") {
		return fail("not_allowed");
	}
	let next = withSide(state, seat, { confirmed: true });
	next = push({ ...next, lastActivityAt: now }, now, {
		kind: "confirmed",
		seat,
	});
	// Both confirmed: the server moves everything in one transaction.
	return ok(
		next.sides[otherSeat(seat)].confirmed
			? { ...next, endedAt: now, phase: "completed" }
			: next
	);
}
