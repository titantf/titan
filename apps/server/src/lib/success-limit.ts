// The limiter of a route a player may use only a few times an hour or a day
// (make a guild, send a staff application). A refused try, such as a name that
// is taken or a form with a mistake, does not use one of those up (#4853).
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";

import type { AppEnv } from "./http";
import { type RateLimitOptions, rateLimit } from "./rate-limit";

/** Tries a minute, refused ones too: enough to correct a form, not to hammer. */
export const TRIES_PER_MINUTE = 20;

/**
 * `max` successful requests in each window. It goes after `idempotent()`: a
 * request sent again gets its first answer and is not counted twice (#5346).
 */
export const successLimit = (
	options: Pick<RateLimitOptions, "by" | "key" | "max" | "windowMs">
): MiddlewareHandler<AppEnv> => {
	const tries = rateLimit({
		...options,
		key: `${options.key}:try`,
		max: TRIES_PER_MINUTE,
		windowMs: 60_000,
	});
	const limit = rateLimit({ ...options, countRefused: false });
	return createMiddleware<AppEnv>(async (c, next) => {
		await tries(c, async () => {
			await limit(c, next);
		});
	});
};
