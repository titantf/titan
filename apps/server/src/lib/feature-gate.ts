// Fail-closed switches for restored features that wait on a security fix.
// A gated route answers 404 FEATURE_OFF unless its env flag is exactly true,
// so a missing, empty or malformed value keeps the feature off.
import type { FeatureSwitchKey } from "@hype/contracts/feature-switches";
import { createMiddleware } from "hono/factory";

import { ENV } from "../env.server";
import type { AppEnv } from "./http";
import { HttpError } from "./http";

/** The env flags that hold a restored feature off (see apps/server/.env.schema). */
export type FeatureFlag =
	| "FACTIONS_API_ENABLED"
	| "GUILDS_API_ENABLED"
	| "ITEMS_HISTORY_ENABLED"
	| "PLAYER_JOBS_COMMUNITY_ENABLED"
	| "TF2_STEAM_API_ENABLED"
	| "TF2_TRADING_API_ENABLED";

/** True only when the flag is set to true; read on every call so tests can flip it. */
export const featureOn = (flag: FeatureFlag): boolean => ENV[flag] === true;

/** The API mounts a flag holds off (routes/index.ts puts `featureGate` on them). */
export const GATED_MOUNTS: Readonly<Record<string, FeatureFlag>> = {
	"/api/factions": "FACTIONS_API_ENABLED",
	"/api/guilds": "GUILDS_API_ENABLED",
	"/api/items": "ITEMS_HISTORY_ENABLED",
	"/api/tf2/steam": "TF2_STEAM_API_ENABLED",
	"/api/tf2/trading": "TF2_TRADING_API_ENABLED",
};

/**
 * Paths under a gated mount that answer whatever its flag says: the public
 * drops feed and its summary, under /api/items. They mask private profiles
 * and inventories for everybody and leave banned players out (rest.md M-1,
 * services/inventory/drops-views.ts); one copy's history and a store item's
 * recent moves stay behind ITEMS_HISTORY_ENABLED. Exact paths only.
 */
export const OPEN_UNDER_GATE: ReadonlySet<string> = new Set([
	"/api/items/drops",
	"/api/items/drops/summary",
]);

/** The switches an env flag holds (`servers` follows the server registry). */
export type EnvSwitchKey = Exclude<FeatureSwitchKey, "servers">;

/** The env flag behind each env switch the web reads (`GET /api/core/flags/switches`). */
const SWITCH_FLAGS: Readonly<Record<EnvSwitchKey, FeatureFlag>> = {
	factions: "FACTIONS_API_ENABLED",
	guilds: "GUILDS_API_ENABLED",
	items: "ITEMS_HISTORY_ENABLED",
};

/** Every env switch as on/off, from the same `featureOn` the gates use. */
export const envSwitches = (): Record<EnvSwitchKey, boolean> =>
	Object.fromEntries(
		Object.entries(SWITCH_FLAGS).map(([key, flag]) => [key, featureOn(flag)])
	) as Record<EnvSwitchKey, boolean>;

/** The flag holding `path` off right now (404 FEATURE_OFF), if any. */
export const heldOffBy = (path: string): FeatureFlag | undefined =>
	OPEN_UNDER_GATE.has(path)
		? undefined
		: Object.entries(GATED_MOUNTS).find(
				([mount, flag]) =>
					(path === mount || path.startsWith(`${mount}/`)) && !featureOn(flag)
			)?.[1];

/**
 * Middleware: 404 for every request under the mount while `flag` is off,
 * except the paths in `OPEN_UNDER_GATE`.
 */
export const featureGate = (flag: FeatureFlag) =>
	createMiddleware<AppEnv>(async (c, next) => {
		if (!(featureOn(flag) || OPEN_UNDER_GATE.has(c.req.path))) {
			throw new HttpError(404, "FEATURE_OFF", "Not found");
		}
		await next();
	});
