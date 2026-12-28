// Counts that take long because they are large. Every player follows the owner
// of titan.tf (./owner-follow.ts), so counting those followers walks some
// 470,000 index entries, and the profile page waited for it on every view
// (#1459). A large count is shown short ("473.6K"), so it may be a little old.

/** From here a profile shows the count short, so one more does not show. */
export const LARGE_COUNT = 10_000;
/** A count younger than this is answered as it is. */
export const FRESH_MS = 60_000;
/** An older one is still answered, and counted again behind it, until this. */
export const KEPT_MS = 60 * 60_000;

/**
 * `count` with a memory for large answers, in this process. Small ones are
 * counted on every call: there a player sees their own follow at once.
 */
export function rememberLarge(
	count: (key: string) => Promise<number>,
	now: () => number = Date.now
): (key: string) => Promise<number> {
	const known = new Map<string, { at: number; count: number }>();
	const counting = new Set<string>();

	const recount = async (key: string) => {
		const at = now();
		const found = await count(key);
		if (found >= LARGE_COUNT) {
			known.set(key, { at, count: found });
		} else {
			known.delete(key);
		}
		return found;
	};

	const recountBehind = async (key: string) => {
		if (counting.has(key)) {
			return;
		}
		counting.add(key);
		try {
			await recount(key);
		} catch {
			// The old count stays; the next view tries again.
		} finally {
			counting.delete(key);
		}
	};

	return async (key) => {
		const last = known.get(key);
		const age = last ? now() - last.at : Number.POSITIVE_INFINITY;
		if (!last || age >= KEPT_MS) {
			return await recount(key);
		}
		if (age >= FRESH_MS) {
			recountBehind(key);
		}
		return last.count;
	};
}
