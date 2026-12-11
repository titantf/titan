const POSITIVE_INT_RE = /^[1-9]\d{0,9}$/u;

/**
 * A `[number]` route segment as a positive integer, or null. Strict, unlike
 * `parseInt`, so `/help/article/6abc` is a 404 instead of article #6.
 */
export function parseRouteNumber(segment: string): number | null {
	if (!POSITIVE_INT_RE.test(segment)) {
		return null;
	}
	const n = Number(segment);
	return n <= 2_147_483_647 ? n : null;
}
