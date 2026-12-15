// What the hub works out from the data: the state a card is in at a given
// moment, how far a contract is, which clock it runs against, the filters and
// the order of the board.
import type { ContractKind, HubContract, HubFilter, KindFilter } from "./types";

/**
 * late: past the deadline but still open (it can be finished until the
 * grace time ends). ended: closed without rewards.
 */
export type DisplayState =
	| "offered"
	| "locked"
	| "active"
	| "late"
	| "ready"
	| "claimed"
	| "ended";

export const ms = (iso: string | null): number | null =>
	iso === null ? null : new Date(iso).getTime();

const past = (iso: string | null, nowMs: number): boolean => {
	const at = ms(iso);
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

/** Share done, 0 to 1 (every task weighs the same): the shared helper. */
export { fractionDone } from "@hype/contracts/contract-time";

/**
 * The moment the card's clock runs to: the deadline while active, the end of
 * the grace time once late, the end of the offer on the board. Null: no
 * clock (a finished contract waits for its claim and is never charged).
 */
export function endsAtMs(c: HubContract, state: DisplayState): number | null {
	switch (state) {
		case "active":
			return ms(c.deadline);
		case "late":
			return ms(c.graceEndsAt);
		case "offered":
		case "locked":
			return ms(c.offerEndsAt);
		default:
			return null;
	}
}

export function matchesFilter(
	c: HubContract,
	filter: HubFilter,
	nowMs: number
): boolean {
	if (filter.kind !== "all" && c.kind !== filter.kind) {
		return false;
	}
	const state = displayState(c, nowMs);
	if (filter.show === "ready") {
		return state === "ready";
	}
	return filter.show === "open" ? isOpen(state) : !isOpen(state);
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
	ms(c.claimedAt) ?? ms(c.completedAt) ?? ms(c.deadline) ?? 0;

/**
 * Board order: pinned first, then ready to claim, late, running (the one
 * that ends soonest first, no clock last), on offer, locked. Finished ones
 * come newest first.
 */
export function sortContracts(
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

/** How many contracts each kind chip would show under this state filter. */
export function kindCounts(
	list: readonly HubContract[],
	show: HubFilter["show"],
	nowMs: number
): Record<KindFilter, number> {
	const counts: Record<KindFilter, number> = {
		all: 0,
		challenge: 0,
		class: 0,
		job: 0,
		quest: 0,
		side: 0,
	};
	for (const c of list) {
		if (matchesFilter(c, { kind: "all", show }, nowMs)) {
			counts.all += 1;
			counts[c.kind] += 1;
		}
	}
	return counts;
}

export const readyIds = (
	list: readonly HubContract[],
	nowMs: number
): string[] =>
	list.filter((c) => displayState(c, nowMs) === "ready").map((c) => c.id);

/** The running or late contract whose clock ends first, if any has a clock. */
export function endingSoonest(
	list: readonly HubContract[],
	nowMs: number
): { contract: HubContract; endsAt: number } | null {
	let best: { contract: HubContract; endsAt: number } | null = null;
	for (const contract of list) {
		const state = displayState(contract, nowMs);
		const endsAt =
			state === "active" || state === "late" ? endsAtMs(contract, state) : null;
		if (endsAt !== null && (best === null || endsAt < best.endsAt)) {
			best = { contract, endsAt };
		}
	}
	return best;
}

/** Quests the player holds now, for the "4 of 5" line. */
export const openCount = (
	list: readonly HubContract[],
	kind: ContractKind,
	nowMs: number
): number =>
	list.filter(
		(c) =>
			c.kind === kind &&
			["active", "late", "ready"].includes(displayState(c, nowMs))
	).length;
