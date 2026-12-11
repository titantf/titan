// The rate limits of the TF2 Steam reads. Every lookup and equipped read may
// spend a call of the one shared Steam Web API key, so they are limited per
// account when signed in and, tighter, per address when signed out (IPv6 per
// /64). The counts live in MongoDB so every server process shares them. The
// site's own call budget (services/tf2/steam/budget.ts) caps the key on top:
// these limits keep one caller from spending that budget for everyone.

import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../../lib/http";
import { rateLimit } from "../../lib/http";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Reads a signed-in account may make. */
export const ACCOUNT_READS = { perHour: 300, perMinute: 30 } as const;
/** Reads one address may make signed out. */
export const GUEST_READS = { perHour: 60, perMinute: 10 } as const;
/** Forced refreshes of the own loadout an account may ask for. */
export const OWN_REFRESHES = { per10Minutes: 5 } as const;
/** Status reads per caller; the status costs no Steam call. */
export const STATUS_READS_PER_MINUTE = 120;

/** Runs `first`, then `second`, then the route. */
function both(
	first: MiddlewareHandler<AppEnv>,
	second: MiddlewareHandler<AppEnv>
): MiddlewareHandler<AppEnv> {
	return createMiddleware<AppEnv>(async (c, next) => {
		await first(c, async () => {
			await second(c, next);
		});
	});
}

function windows(
	key: string,
	by: "user" | "ip",
	{ perHour, perMinute }: { perHour: number; perMinute: number }
): MiddlewareHandler<AppEnv> {
	return both(
		rateLimit({
			by,
			key: `${key}.minute`,
			max: perMinute,
			windowMs: MINUTE_MS,
		}),
		rateLimit({ by, key: `${key}.hour`, max: perHour, windowMs: HOUR_MS })
	);
}

const accountReads = windows("tf2.steam.read", "user", ACCOUNT_READS);
const guestReads = windows("tf2.steam.read.guest", "ip", GUEST_READS);

/**
 * The limit of every read that may ask Steam: the account's own when signed
 * in, the address's when signed out. One budget across the routes, so
 * spreading reads over them gains nothing.
 */
export const steamReadLimit = createMiddleware<AppEnv>((c, next) =>
	c.get("user") ? accountReads(c, next) : guestReads(c, next)
);

const ownRefreshLimit = rateLimit({
	key: "tf2.steam.refresh",
	max: OWN_REFRESHES.per10Minutes,
	windowMs: 10 * MINUTE_MS,
});

/** A forced refresh (?refresh=true) of the own loadout takes from its own, smaller budget too. */
export const refreshLimit = createMiddleware<AppEnv>((c, next) =>
	c.req.query("refresh") === "true" ? ownRefreshLimit(c, next) : next()
);

/** The status read: per account, per address signed out, in this process. */
export const statusLimit = rateLimit({
	key: "tf2.steam.status",
	max: STATUS_READS_PER_MINUTE,
	store: "memory",
	windowMs: MINUTE_MS,
});
