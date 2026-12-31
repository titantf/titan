import type { TitlesPage } from "@hype/contracts/titles";

/** While a title is still being decided, or its new holder is late: look again. */
const PENDING_POLL_MS = 30_000;

/**
 * How soon the page asks again. A move time in the past means the answer is
 * from before the move: that one read came too early (the viewer's clock is
 * fast) or failed, and the old holders must not stay up.
 */
export function titlesPoll(
	page: TitlesPage | undefined,
	now: number
): number | false {
	if (!page) {
		return false;
	}
	const moved = [page.movesAt, page.weekMovesAt].some(
		(at) => Date.parse(at) <= now
	);
	const pending = [...page.daily, ...page.regions].some(
		(card) => card.state === "pending"
	);
	return moved || pending ? PENDING_POLL_MS : false;
}

/** Query key of `GET /api/titles` (the page, and what a revoke refreshes). */
export const TITLES_QUERY_KEY = ["titles", "page"] as const;

export const TITLES_PATH = "/api/titles";
