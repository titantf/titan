// Age checks on the server (contracts/age.ts; CEO, 7 Dec 2026): the site is
// for 16 and over, the casino, crates, the arcade and card checkouts for 18
// and over. Three middlewares, one rule each:
// - `ageGate` (app.ts, every /api/* request after the session loads): a
//   signed-in user who has not confirmed 16 or older gets 403
//   AGE_CONFIRMATION_REQUIRED from every route except the few the web needs
//   to show and send the confirmation (`AGE_OPEN_PATHS`). Accounts a game
//   server created have no answer either, so their first web visit asks.
// - `adultGate` (routes/index.ts, real-money checkouts): 401 signed out, 403
//   ADULT_CONFIRMATION_REQUIRED without the 18+ confirmation.
// - `arcadeGate` (routes/index.ts, every casino, crate and arcade mount):
//   404 for every method while the `arcade` kill switch is off, then
//   `adultGate` for every play, open and buy (anything but a read).
import {
	ADULT_REQUIRED_CODE,
	AGE_REQUIRED_CODE,
	isAdult,
	isAgeConfirmed,
} from "@hype/contracts/age";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";

import { isFlagEnabled } from "../services/core/flags";
import { ageChecksOn } from "./age-checks";
import { HttpError, notFound, unauthorized } from "./errors";
import type { AppEnv } from "./http";

/** The age bracket stored on the session's user (Better Auth additional field). */
export const ageBracketOf = (user: unknown): unknown =>
	(user as { ageBracket?: unknown } | null)?.ageBracket ?? null;

/**
 * What a signed-in user without the 16+ confirmation may still call: who they
 * are, the answer itself, the public flags and the crash reports. Sign-out is
 * a Better Auth route (`/api/auth/*`), which this gate never sees.
 */
export const AGE_OPEN_PATHS: readonly { method: string; path: string }[] = [
	{ method: "GET", path: "/api/core/me" },
	{ method: "GET", path: "/api/core/viewer" },
	{ method: "POST", path: "/api/core/age" },
	{ method: "GET", path: "/api/core/flags" },
	{ method: "GET", path: "/api/core/flags/switches" },
	{ method: "POST", path: "/api/core/client-errors" },
];

export const isAgeOpenPath = (method: string, path: string): boolean => {
	const m = method === "HEAD" ? "GET" : method;
	return AGE_OPEN_PATHS.some((open) => open.method === m && open.path === path);
};

export const ageRequired = () =>
	new HttpError(
		403,
		AGE_REQUIRED_CODE,
		"Confirm you are 16 or older to use titan"
	);

export const adultRequired = () =>
	new HttpError(
		403,
		ADULT_REQUIRED_CODE,
		"Confirm you are 18 or older to use this"
	);

/** 403 for a signed-in user without the 16+ confirmation (see the file header). */
export const ageGate = createMiddleware<AppEnv>(async (c, next) => {
	const user = c.get("user");
	if (
		ageChecksOn() &&
		user &&
		!isAgeConfirmed(ageBracketOf(user)) &&
		!isAgeOpenPath(c.req.method, c.req.path)
	) {
		throw ageRequired();
	}
	await next();
});

/** 401 signed out, 403 without the 18+ confirmation. */
export const adultGate: MiddlewareHandler<AppEnv> = createMiddleware<AppEnv>(
	async (c, next) => {
		const user = c.get("user");
		if (!user) {
			throw unauthorized();
		}
		if (ageChecksOn() && !isAdult(ageBracketOf(user))) {
			throw adultRequired();
		}
		await next();
	}
);

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Casino, crates and arcade: 404 while the `arcade` kill switch is off
 * (every method, like a route that does not exist), then the 18+ check on
 * every play, open and buy. Reads stay open to the signed out, as the
 * lobbies and provably-fair pages always were.
 */
export const arcadeGate = createMiddleware<AppEnv>(async (c, next) => {
	if (!(await isFlagEnabled("arcade"))) {
		throw notFound();
	}
	if (READS.has(c.req.method)) {
		return next();
	}
	return adultGate(c, next);
});
