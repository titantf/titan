// Pure rules for community votes (no DB access): payouts, open/closed state,
// percentages and the winner of a tally.
import type { ReviewResult, VoteCategory } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { cleanLegacyText, isLegacyDoc } from "@hype/db/lib/legacy-content";

/**
 * Legacy payout: mt_rand(min_reward*10, max_reward*10) / 10 dollars — uniform
 * on a 10-cent grid. Inputs/outputs are integer cents. 0 when max ≤ 0.
 */
export function rollPayout(
	minCents: number,
	maxCents: number,
	rng: (min: number, maxExclusive: number) => number = randomInt
): number {
	if (maxCents <= 0) {
		return 0;
	}
	const lo = Math.trunc(Math.max(0, minCents) / 10);
	const hi = Math.trunc(maxCents / 10);
	if (hi < lo) {
		return hi * 10;
	}
	return rng(lo, hi + 1) * 10;
}

/**
 * Text of a vote or an answer. One from the old site still holds the escapes
 * it was stored with (`\r\n`, `\'`); they become what they stand for.
 */
export const voteText = (
	doc: { legacyId?: unknown },
	text: string | null | undefined
): string => (isLegacyDoc(doc) ? cleanLegacyText(text ?? "") : (text ?? ""));

/** The vote with its words as its page shows them, for messages about it. */
export const readableVote = <
	T extends {
		description?: string | null;
		legacyId?: unknown;
		title: string;
	},
>(
	vote: T
): T => ({
	...vote,
	description: voteText(vote, vote.description),
	title: voteText(vote, vote.title),
});

/** Ended (legacy: end > 0 AND end < now). */
export const isExpired = (
	vote: { endsAt?: Date | null },
	now = Date.now()
): boolean => Boolean(vote.endsAt && vote.endsAt.getTime() <= now);

/** Accepted or closed (by author or moderator). */
export const isResolved = (result: string | null | undefined): boolean =>
	result === "accepted" || (result ?? "").startsWith("closed");

/** Voting allowed: not deleted, not expired and (port fix) not accepted/closed. */
export const isVotingOpen = (
	vote: { deleted?: boolean; endsAt?: Date | null; result?: string },
	now = Date.now()
): boolean =>
	!(vote.deleted || isExpired(vote, now) || isResolved(vote.result));

/** A vote's category (#399); one from before the field is "none". */
export const categoryOf = (vote: { category?: string | null }): VoteCategory =>
	vote.category === "bug" || vote.category === "suggestion"
		? vote.category
		: "none";

/** Percentage with 2 decimals (legacy number_format + strip '.00'). */
export const percentOf = (count: number, total: number): number =>
	total > 0 ? Math.round((count / total) * 10_000) / 100 : 0;

export const STATUS_LABEL: Record<ReviewResult, string> = {
	accepted: "Accepted",
	changes: "Needs changes",
	closed: "Closed",
	closed_mod: "Closed by mod",
	pending: "Pending",
};

/**
 * The label players see: "pending" only means nobody reviewed the vote yet,
 * so an open vote reads "In progress" and one whose time ran out "Ended".
 */
export const voteStatusLabel = (
	result: ReviewResult,
	expired: boolean
): string => {
	if (result !== "pending") {
		return STATUS_LABEL[result];
	}
	return expired ? "Ended" : "In progress";
};

/* ---------------------------------- tally --------------------------------- */

export interface OptionCount {
	/** Normal (non-ticket) rows for the option. */
	count: number;
	/** Voting-ticket rows for the option. */
	tickets: number;
}

export interface OptionRef {
	id: string;
	position: number;
}

export interface OptionRow extends OptionRef {
	text: string;
}

export interface Tally {
	counts: Map<string, OptionCount>;
	/** Ticket rows on the vote (including rows of options deleted since). */
	tickets: number;
	/** Normal rows on the vote (including rows of options deleted since). */
	votes: number;
	/** Highest normal count; ties → lowest position. null when nobody voted. */
	winnerId: string | null;
}

/** One `$group` row: rows per (option, ticket flag). */
export interface TallyRow {
	n: number;
	optionId: string;
	ticket: boolean;
}

/** Fold grouped result rows into per-option counts, totals and the winner. */
export function summarizeTally(
	options: readonly OptionRef[],
	rows: readonly TallyRow[]
): Tally {
	const counts = new Map<string, OptionCount>();
	for (const o of options) {
		counts.set(o.id, { count: 0, tickets: 0 });
	}
	let votes = 0;
	let tickets = 0;
	for (const r of rows) {
		const entry = counts.get(r.optionId);
		if (r.ticket) {
			tickets += r.n;
			if (entry) {
				entry.tickets += r.n;
			}
		} else {
			votes += r.n;
			if (entry) {
				entry.count += r.n;
			}
		}
	}
	let winnerId: string | null = null;
	let best = 0;
	for (const o of [...options].sort((a, b) => a.position - b.position)) {
		const c = counts.get(o.id)?.count ?? 0;
		if (c > best) {
			best = c;
			winnerId = o.id;
		}
	}
	return { counts, tickets, votes, winnerId };
}

/** Every option with its answers, for the result bars. */
export const resultRows = (options: readonly OptionRow[], tally: Tally) =>
	options.map((o) => {
		const { count, tickets } = tally.counts.get(o.id) ?? {
			count: 0,
			tickets: 0,
		};
		return {
			count,
			optionId: o.id,
			percentage: percentOf(count, tally.votes),
			text: o.text,
			ticketCount: tickets,
			winner: tally.winnerId === o.id,
		};
	});
