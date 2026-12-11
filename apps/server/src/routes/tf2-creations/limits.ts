// The rate limits of one creation kind's routes, per account (per address
// for the signed-out reads). Written once here so the routes and their tests
// read the same buckets.

import type { CreationKind } from "@hype/contracts/tf2-creations/common";

import type { RateLimitOptions } from "../../lib/rate-limit";

export type CreationLimitName = "create" | "read" | "save" | "write";

/**
 * New documents (saved or copied) share one budget; so do edits and
 * deletes, and saves and unsaves. Reads are counted in this process only.
 */
export function creationRateLimits(
	kind: CreationKind
): Record<CreationLimitName, RateLimitOptions> {
	const key = `tf2.creations.${kind}`;
	return {
		create: { key: `${key}.create`, max: 30, windowMs: 600_000 },
		read: { key: `${key}.read`, max: 240, store: "memory", windowMs: 60_000 },
		save: { key: `${key}.save`, max: 60, windowMs: 60_000 },
		write: { key: `${key}.write`, max: 60, windowMs: 60_000 },
	};
}
