// The live trade state machine: applies one action to a trade and returns
// the new state, or the reason it was refused. Pure (no clock, no network):
// the caller passes `now`. The browser runs it to draw the table; the SERVER
// must run the same rules and be the only one that is believed.
//
// trade-rules.ts: states, time limits, who may do what.
// trade-steps.ts: the players' steps and what clears Ready.
// This file: invites, connections, vanished items, time, and the dispatcher.
import type {
	TradeAction,
	TradeContext,
	TradeResult,
	TradeState,
} from "./trade-rules";
import {
	allowed,
	graceLeft,
	idleLeft,
	inviteLeft,
	isLive,
} from "./trade-rules";
import {
	changeAmount,
	changeItem,
	confirm,
	endTrade,
	fail,
	offerChanged,
	ok,
	push,
	ready,
	unready,
	withSide,
} from "./trade-steps";
import { otherSeat, SEATS } from "./types";

export * from "./trade-rules";

function answerInvite(
	state: TradeState,
	action: Extract<TradeAction, { type: "accept" | "decline" }>,
	now: number
): TradeResult {
	if (state.phase !== "invited") {
		return fail("wrong_phase");
	}
	if (action.seat !== "blu") {
		return fail("not_allowed");
	}
	if (action.type === "decline") {
		return ok(endTrade(state, now, "declined", "blu"));
	}
	const open: TradeState = { ...state, lastActivityAt: now, phase: "open" };
	return ok(push(open, now, { kind: "joined", seat: "blu" }));
}

function connection(
	state: TradeState,
	action: Extract<TradeAction, { type: "disconnect" | "reconnect" }>,
	now: number
): TradeResult {
	const { seat } = action;
	if (state.phase === "invited") {
		// The inviter walking away takes the invite with them.
		return ok(
			action.type === "disconnect" && seat === "red"
				? endTrade(state, now, "cancelled", seat)
				: state
		);
	}
	if (!isLive(state)) {
		return fail("wrong_phase");
	}
	const gone = state.sides[seat].presence === "gone";
	if (action.type === "reconnect") {
		if (!gone) {
			return ok(state);
		}
		const back = withSide(state, seat, { goneAt: null, presence: "here" });
		return ok(push(back, now, { kind: "back", seat }));
	}
	if (gone) {
		return ok(state);
	}
	// Nobody is "ready" while away from the table, and a review stops.
	let next = withSide(state, seat, {
		confirmed: false,
		goneAt: now,
		presence: "gone",
		ready: false,
	});
	next = withSide(next, otherSeat(seat), { confirmed: false });
	next = { ...next, phase: "open", reviewAt: null };
	return ok(push(next, now, { kind: "gone", seat }));
}

function itemUnavailable(
	state: TradeState,
	itemId: string,
	now: number
): TradeResult {
	const owner = SEATS.find((s) => state.sides[s].items.includes(itemId));
	if (!(owner && isLive(state))) {
		return ok(state);
	}
	// A final review never changes under the players' eyes: it ends.
	if (state.phase === "review") {
		return ok(endTrade(state, now, "item_unavailable", owner, itemId));
	}
	const next = withSide(state, owner, {
		items: state.sides[owner].items.filter((id) => id !== itemId),
	});
	const logged = push(next, now, {
		itemId,
		kind: "item_unavailable",
		seat: owner,
	});
	return ok(offerChanged(logged, now, null));
}

function tick(state: TradeState, now: number): TradeState {
	if (state.phase === "invited") {
		return inviteLeft(state, now) === 0
			? endTrade(state, now, "invite_expired", null)
			: state;
	}
	if (!isLive(state)) {
		return state;
	}
	const gone = SEATS.find((s) => graceLeft(state, s, now) === 0);
	if (gone) {
		return endTrade(state, now, "gone", gone);
	}
	return idleLeft(state, now) === 0
		? endTrade(state, now, "timed_out", null)
		: state;
}

/** Applies one action. An illegal one changes nothing and says why. */
export function applyTrade(
	state: TradeState,
	action: TradeAction,
	now: number,
	ctx: TradeContext
): TradeResult {
	switch (action.type) {
		case "tick":
			return ok(tick(state, now));
		case "accept":
		case "decline":
			return answerInvite(state, action, now);
		case "cancel":
			return allowed(state, action.seat, now).cancel
				? ok(endTrade(state, now, "cancelled", action.seat))
				: fail("wrong_phase");
		case "add_item":
		case "remove_item":
			return changeItem(state, action, now, ctx);
		case "set_credits":
		case "set_gems":
			return changeAmount(state, action, now, ctx);
		case "ready":
			return ready(state, action, now);
		case "unready":
			return unready(state, action.seat, now);
		case "confirm":
			return confirm(state, action, now);
		case "presence":
			return isLive(state) && state.sides[action.seat].presence !== "gone"
				? ok(withSide(state, action.seat, { presence: action.presence }))
				: fail("wrong_phase");
		case "activity":
			return isLive(state)
				? ok({ ...state, lastActivityAt: now })
				: fail("wrong_phase");
		case "disconnect":
		case "reconnect":
			return connection(state, action, now);
		case "item_unavailable":
			return itemUnavailable(state, action.itemId, now);
		default:
			return fail("not_allowed");
	}
}
