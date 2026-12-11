// What the table shows, worked out from the trade state: which tiles just
// changed, what is different since the viewer pressed Ready, the one-line
// status and the wording of the activity lines. Pure.
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import type { TradeError, TradeEvent, TradeState } from "./trade-machine";
import { confirmOpensIn, LIVE_TRADE_MAX_ITEMS } from "./trade-machine";
import type { OfferDiff } from "./trade-safety";
import { diffOffers, isSameOffer, newAccountDays } from "./trade-safety";
import type { Seat, TradePlayer } from "./types";
import { otherSeat } from "./types";

/** How long a change keeps its "New" or "Removed" mark. */
export const HIGHLIGHT_MS = 6000;

export interface SideMarks {
	creditsFresh: boolean;
	/** Items on the side that just arrived, or arrived since the viewer's Ready. */
	fresh: string[];
	gemsFresh: boolean;
	/** Items that just left the side: drawn struck through for a moment. */
	ghosts: string[];
}

const recent = (event: TradeEvent, now: number) =>
	now - event.at < HIGHLIGHT_MS && now >= event.at;

/**
 * What is different on the other side since the viewer pressed Ready, or
 * null when nothing is (or they never pressed it, or are ready right now).
 */
export function changedSinceReady(
	trade: TradeState,
	viewer: Seat
): OfferDiff | null {
	const me = trade.sides[viewer];
	if (!me.sawAtReady || me.ready) {
		return null;
	}
	const diff = diffOffers(me.sawAtReady, trade.sides[otherSeat(viewer)]);
	return isSameOffer(diff) ? null : diff;
}

/** The marks of one side of the table, as `viewer` should see them. */
export function sideMarks(
	trade: TradeState,
	seat: Seat,
	viewer: Seat,
	now: number
): SideMarks {
	const side = trade.sides[seat];
	const fresh = new Set<string>();
	const ghosts = new Set<string>();
	let creditsFresh = false;
	let gemsFresh = false;
	for (const event of trade.events) {
		if (event.seat !== seat || !recent(event, now)) {
			continue;
		}
		if (event.kind === "item_added") {
			fresh.add(event.itemId);
		} else if (
			event.kind === "item_removed" ||
			event.kind === "item_unavailable"
		) {
			ghosts.add(event.itemId);
		} else if (event.kind === "credits") {
			creditsFresh = true;
		} else if (event.kind === "gems") {
			gemsFresh = true;
		}
	}
	// The other side keeps its marks until the viewer presses Ready again.
	const since = seat === viewer ? null : changedSinceReady(trade, viewer);
	if (since) {
		for (const id of since.added) {
			fresh.add(id);
		}
		for (const id of since.removed) {
			ghosts.add(id);
		}
		creditsFresh ||= since.credits !== null;
		gemsFresh ||= since.gems !== null;
	}
	return {
		creditsFresh,
		fresh: side.items.filter((id) => fresh.has(id)),
		gemsFresh,
		ghosts: [...ghosts].filter((id) => !side.items.includes(id)),
	};
}

/**
 * The "Ready was cleared" notice: the newest clearing that took the
 * viewer's Ready away, until they press Ready again.
 */
export function clearedNotice(
	trade: TradeState,
	viewer: Seat
): Extract<TradeEvent, { kind: "ready_cleared" }> | null {
	if (trade.phase !== "open" || trade.sides[viewer].ready) {
		return null;
	}
	for (let i = trade.events.length - 1; i >= 0; i -= 1) {
		const event = trade.events[i];
		if (event?.kind === "ready" && event.seat === viewer) {
			return null;
		}
		if (event?.kind === "ready_cleared") {
			return event.wasReady.includes(viewer) ? event : null;
		}
	}
	return null;
}

/** "0:42" */
export function formatClock(ms: number): string {
	const seconds = Math.max(0, Math.ceil(ms / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One line under the table: where the trade stands for the viewer. */
export function statusLine(
	trade: TradeState,
	viewer: Seat,
	partner: string,
	now: number
): string {
	const me = trade.sides[viewer];
	const them = trade.sides[otherSeat(viewer)];
	if (trade.phase === "review") {
		const wait = confirmOpensIn(trade, now);
		if (wait > 0) {
			return "Final review. Read both sides. Confirm unlocks in a moment.";
		}
		if (me.confirmed) {
			return `You confirmed. Waiting for ${partner}.`;
		}
		return them.confirmed
			? `${partner} confirmed. The trade happens when you confirm.`
			: "Final review. The trade happens when you both confirm.";
	}
	if (them.presence === "gone") {
		return `${partner} left the table. Nothing moves while they are away.`;
	}
	if (me.ready) {
		return `You are ready. Waiting for ${partner}.`;
	}
	if (them.ready) {
		return `${partner} is ready. Check both sides, then press Ready.`;
	}
	return "Any change by either of you clears Ready for both.";
}

/** A line of the activity log, from the viewer's point of view. */
export function eventLine(
	event: TradeEvent,
	viewer: Seat,
	partner: string,
	itemName: (id: string) => string
): string | null {
	const mine = event.seat === viewer;
	const who = mine ? "You" : partner;
	switch (event.kind) {
		case "joined":
			return mine ? "You joined the table." : `${partner} joined the table.`;
		case "item_added":
			return `${who} put down ${itemName(event.itemId)}.`;
		case "item_removed":
			return `${who} took off ${itemName(event.itemId)}.`;
		case "item_unavailable":
			return `${itemName(event.itemId)} left ${mine ? "your" : `${partner}'s`} inventory and was taken off.`;
		case "credits":
			return `${who} changed credits from ${formatCredits(event.from)} to ${formatCredits(event.to)}.`;
		case "gems":
			return `${who} changed gems from ${formatNumber(event.from)} to ${formatNumber(event.to)}.`;
		case "ready":
			return mine ? "You are ready." : `${partner} is ready.`;
		case "unready":
			return mine
				? "You are not ready anymore."
				: `${partner} is not ready anymore.`;
		case "ready_cleared":
			return "Ready was cleared for both.";
		case "confirmed":
			return mine ? "You confirmed." : `${partner} confirmed.`;
		case "gone":
			return mine ? "You left the table." : `${partner} left the table.`;
		case "back":
			return mine ? "You are back." : `${partner} is back.`;
		default:
			return null;
	}
}

const MONEY = /^\$?\s*(?<whole>\d+)?(?:[.,](?<cents>\d{1,2}))?$/u;

/**
 * A typed credits amount in cents: "2.5", "2,50" and "$2.50" are 250, an
 * empty field is 0. Null when it is not an amount (letters, a minus, more
 * than two decimals).
 */
export function parseCents(text: string): number | null {
	const typed = text.trim();
	if (typed === "") {
		return 0;
	}
	const match = MONEY.exec(typed);
	if (!match || (match[1] === undefined && match[2] === undefined)) {
		return null;
	}
	return Number(match[1] ?? 0) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

/** "Joined 2 days ago, no finished trades yet." for a new account, else null. */
export function joinedText(player: TradePlayer, now: number): string | null {
	const days = newAccountDays(player.joinedAt, now);
	if (days === null) {
		return null;
	}
	const joined =
		days === 0 ? "Joined today" : `Joined ${countLabel(days, "day")} ago`;
	return player.tradesCompleted === 0
		? `${joined}, no finished trades yet.`
		: `${joined}, ${countLabel(player.tradesCompleted, "finished trade")}.`;
}

/** What the player reads when the table refuses a press. */
export const TRADE_ERROR_TEXT: Record<TradeError, string> = {
	already_done: "That is already done.",
	already_on_table: "That item is already on the table.",
	bad_amount: "Enter a whole amount, zero or more.",
	countdown_running: "Confirm is still locked. Read both sides first.",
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
