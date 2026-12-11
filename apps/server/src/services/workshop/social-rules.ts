// Pure rules for workshop votes, favourites and collections (no DB access).
import type { VoteValue } from "@hype/contracts/workshop-social";

export {
	WORKSHOP_COLLECTION_ITEMS_MAX,
	WORKSHOP_COLLECTIONS_MAX,
	WORKSHOP_COLLECTIONS_PAGE_SIZE,
	WORKSHOP_FAVOURITES_MAX,
	WORKSHOP_FEATURED_COLLECTIONS_MAX,
} from "@hype/contracts/workshop-social";

/** z for a 95% confidence interval. */
const Z = 1.96;
const BEST_PRECISION = 1_000_000;

/**
 * Lower bound of the Wilson score interval for the share of upvotes: how good
 * a submission is at least, given how few votes it may have. 3 of 3 scores
 * 0.44, 90 of 100 scores 0.83, so a handful of votes never beats a proven
 * favourite. No votes = 0. Rounded to 6 decimals (stable ties).
 */
export function wilsonLowerBound(upvotes: number, downvotes: number): number {
	const n = upvotes + downvotes;
	if (n <= 0) {
		return 0;
	}
	const p = upvotes / n;
	const z2 = Z * Z;
	const centre = p + z2 / (2 * n);
	const margin = Z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
	const bound = (centre - margin) / (1 + z2 / n);
	return Math.round(Math.max(0, bound) * BEST_PRECISION) / BEST_PRECISION;
}

/** The two stored sort keys for a pair of counters. */
export function voteSortKeys(upvotes: number, downvotes: number) {
	return {
		voteBest: wilsonLowerBound(upvotes, downvotes),
		voteScore: upvotes - downvotes,
	};
}

/** A stored `WorkshopRating.response` (or no row) as a vote value. */
export const voteOfResponse = (
	response: boolean | null | undefined
): VoteValue => {
	if (response === true) {
		return 1;
	}
	return response === false ? -1 : 0;
};

/** How the two counters move when one player's vote goes `from` → `to`. */
export function voteDelta(from: VoteValue, to: VoteValue) {
	return {
		down: (to === -1 ? 1 : 0) - (from === -1 ? 1 : 0),
		up: (to === 1 ? 1 : 0) - (from === 1 ? 1 : 0),
	};
}

/**
 * A reorder must name exactly the items the collection holds: the same ids,
 * each once. Returns why it is refused, or null.
 */
export function reorderProblem(
	current: readonly string[],
	next: readonly string[]
): string | null {
	if (new Set(next).size !== next.length) {
		return "The order lists a submission twice";
	}
	if (next.length !== current.length) {
		return "The order must list every submission of the collection once";
	}
	const have = new Set(current);
	return next.every((id) => have.has(id))
		? null
		: "The order names a submission that is not in the collection";
}

/** Submissions that visitors of a collection do not get. */
export const isHiddenInCollections = (doc: {
	deleted?: boolean | null;
	result?: string | null;
}): boolean =>
	Boolean(doc.deleted) ||
	doc.result === "closed" ||
	doc.result === "closed_mod";
