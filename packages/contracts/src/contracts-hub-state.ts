// What a contracts hub card is at a given moment, which clock it runs
// against, and the board order. Pure, so the page (between two answers) and
// the API (filters and sorts, ./contracts-hub-view.ts) read a card the same
// way.
import type { HubContract } from "./contracts-hub";

/**
 * late: past the deadline but still open (it can be finished until the
 * grace time ends). ended: closed without rewards.
 */
export type DisplayState =
	"offered" | "locked" | "active" | "late" | "ready" | "claimed" | "ended";

export const msOf = (iso: string | null): number | null =>
	iso === null ? null : new Date(iso).getTime();

const past = (iso: string | null, nowMs: number): boolean => {
	const at = msOf(iso);
	return at !== null && nowMs >= at;
};

/**
 * The state at `nowMs`. The clock decides it between two answers from the
 * server: a deadline that passed while the page was open turns the card
 * late (or ended) at once, without a reload.
 */
export function displayState(c: HubContract, nowMs: number): DisplayState {
	switch (c.status) {
		case "offered":
			return past(c.offerEndsAt, nowMs) ? "ended" : "offered";
		case "locked":
			return "locked";
		case "complete":
			return "ready";
		case "rewarded":
			return "claimed";
		case "active":
			if (!past(c.deadline, nowMs)) {
				return "active";
			}
			return c.graceEndsAt !== null && !past(c.graceEndsAt, nowMs)
				? "late"
				: "ended";
		default:
			return "ended";
	}
}

const OPEN: readonly DisplayState[] = [
	"offered",
	"locked",
	"active",
	"late",
	"ready",
];
export const isOpen = (state: DisplayState): boolean => OPEN.includes(state);

/**
 * The moment the card's clock runs to: the deadline while active, the end of
 * the grace time once late, the end of the offer on the board. Null: no
 * clock (a finished contract waits for its claim and is never charged).
 */
export function endsAtMs(c: HubContract, state: DisplayState): number | null {
	switch (state) {
		case "active":
			return msOf(c.deadline);
		case "late":
			return msOf(c.graceEndsAt);
		case "offered":
		case "locked":
			return msOf(c.offerEndsAt);
		default:
			return null;
	}
}

const RANK: Record<DisplayState, number> = {
	active: 3,
	claimed: 6,
	ended: 6,
	late: 2,
	locked: 5,
	offered: 4,
	ready: 1,
};

const finishedAt = (c: HubContract): number =>
	msOf(c.claimedAt) ?? msOf(c.completedAt) ?? msOf(c.deadline) ?? 0;

/**
 * Board order: pinned first, then ready to claim, late, running (the one
 * that ends soonest first, no clock last), on offer, locked. Finished ones
 * come newest first.
 */
export function boardOrder(
	list: readonly HubContract[],
	nowMs: number
): HubContract[] {
	const key = (c: HubContract) => {
		const state = displayState(c, nowMs);
		const open = isOpen(state);
		return {
			at: open
				? (endsAtMs(c, state) ?? Number.POSITIVE_INFINITY)
				: -finishedAt(c),
			rank: open && c.pinned ? 0 : RANK[state],
		};
	};
	return list
		.map((c) => ({ c, k: key(c) }))
		.sort(
			(a, b) =>
				a.k.rank - b.k.rank || a.k.at - b.k.at || a.c.id.localeCompare(b.c.id)
		)
		.map((entry) => entry.c);
}
