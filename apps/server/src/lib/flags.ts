// `requireFlag(key)`: routes of a feature behind a flag answer like a route
// that does not exist (`404 NOT_FOUND`) while the flag is off. A flag that is
// off by default also keeps its routes out of /api/openapi.json, so a hidden
// feature is not listed in the API reference before it ships.
import { hasRole } from "@hype/auth/role-rank";
import {
	FEATURE_FLAGS,
	type FeatureFlagKey,
} from "@hype/contracts/flag-registry";
import type { MiddlewareHandler } from "hono";

import { isFlagEnabled } from "../services/core/flags";
import { isTestAccount } from "../services/core/test-accounts";
import { notFound } from "./errors";
import type { AppEnv } from "./http";
import { tagRoute } from "./route-meta";

export const requireFlag = (key: FeatureFlagKey): MiddlewareHandler<AppEnv> =>
	tagRoute<MiddlewareHandler<AppEnv>>(
		async (_c, next) => {
			if (!(await isFlagEnabled(key))) {
				throw notFound();
			}
			await next();
		},
		{ kind: "flag", listed: FEATURE_FLAGS[key].default }
	);

/**
 * `requireFlag` for a feature staff try out before players get it (#848): while
 * the flag is off, a signed-in admin still gets every route behind it, and
 * everybody else the same 404 as before. The session gives the role, so an
 * expired grant, a sign-in without its second step and the in-game browser do
 * not count as staff. What staff may do is not changed: age, limits and coins
 * are checked behind this as for every player. The website asks the same
 * question for the pages (apps/web lib/staff-trial.ts).
 */
export const requireFlagOrStaff = (
	key: FeatureFlagKey
): MiddlewareHandler<AppEnv> =>
	tagRoute<MiddlewareHandler<AppEnv>>(
		async (c, next) => {
			if (await isFlagEnabled(key)) {
				await next();
				return;
			}
			if (!hasRole(c.get("user")?.role, "admin")) {
				throw notFound();
			}
			await next();
			// Some answers are public for a feature that is on (the fairness check):
			// no shared cache may hand one of a trial to somebody else.
			c.res.headers.set("Cache-Control", "private, no-store");
		},
		{ kind: "flag", listed: FEATURE_FLAGS[key].default }
	);

/**
 * A 404 only while every one of `keys` is off, for routes two features share.
 * Even then the two test accounts pass (#535, services/core/test-accounts.ts);
 * the routes behind this show them nothing but each other's tests.
 */
export const requireFlagOrTester = (
	...keys: FeatureFlagKey[]
): MiddlewareHandler<AppEnv> =>
	tagRoute<MiddlewareHandler<AppEnv>>(
		async (c, next) => {
			const on = await Promise.all(keys.map((key) => isFlagEnabled(key)));
			if (on.includes(true)) {
				await next();
				return;
			}
			if (!isTestAccount(c.get("user")?.id)) {
				throw notFound();
			}
			await next();
			c.res.headers.set("Cache-Control", "private, no-store");
		},
		{ kind: "flag", listed: keys.some((key) => FEATURE_FLAGS[key].default) }
	);

/**
 * For a route of the feature that answers in either case, like the way out of
 * a poker table: it stays out of the API reference as its neighbours do, and
 * is never closed. Goes in front of the route, on `/<route>/*`.
 */
export const documentFlag = (key: FeatureFlagKey): MiddlewareHandler<AppEnv> =>
	tagRoute<MiddlewareHandler<AppEnv>>(
		async (_c, next) => {
			await next();
		},
		{ kind: "flag", listed: FEATURE_FLAGS[key].default }
	);
