// server-admin: small shared helpers.
import { createHash } from "node:crypto";

/** Upper bound of `UnixSeconds` in the contract (2100-01-01). */
const MAX_UNIX = 4_102_444_800;

/** Unix seconds; null for "never" (incl. the lifetime sentinel year 9999). */
export function toUnix(d: Date | null | undefined): number | null {
	if (!d) {
		return null;
	}
	const s = Math.floor(d.getTime() / 1000);
	return s > MAX_UNIX ? null : s;
}

/**
 * Bans given up to the second of `at`, for an unban: one that arrives late never
 * lifts a ban given after it. The game stamps whole seconds.
 */
export const givenUpTo = (at: Date) => ({
	createdAt: { $not: { $gte: new Date(at.getTime() + 1000) } },
});

/** Opaque, deterministic rev of a collection state (count + newest update). */
export function revOf(count: number, newest: Date | null | undefined): string {
	return createHash("sha256")
		.update(`${count}:${newest ? newest.getTime() : 0}`)
		.digest("hex")
		.slice(0, 16);
}

/** Escape user text for a literal `$regex` match (legacy `LIKE '%x%'`). */
export { escapeRegex } from "@hype/db/lib/text";
