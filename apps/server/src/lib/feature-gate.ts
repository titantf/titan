// Fail-closed switches for restored features that wait on a security fix.
// A gated route answers 404 FEATURE_OFF unless its env flag is exactly true,
// so a missing, empty or malformed value keeps the feature off.
import { createMiddleware } from "hono/factory";

import { ENV } from "../env.server";
import { HttpError } from "./errors";
// Type only: ./http loads the app (`../services`), and the services that ask
// featureOn (game player jobs) must not, or a test file with its own
// database is already connected to the shared one.
import type { AppEnv } from "./http";
import { tagRoute } from "./route-meta";

/** The env flags that hold a restored feature off (see apps/server/.env.schema). */
export type FeatureFlag =
	| "FACTIONS_API_ENABLED"
	| "PLAYER_JOBS_COMMUNITY_ENABLED";

/** True only when the flag is set to true; read on every call so tests can flip it. */
export const featureOn = (flag: FeatureFlag): boolean => ENV[flag] === true;

/** The API mounts a flag holds off (routes/index.ts puts `featureGate` on them). */
export const GATED_MOUNTS: Readonly<Record<string, FeatureFlag>> = {
	"/api/factions": "FACTIONS_API_ENABLED",
};

/** The flag holding `path` off right now (404 FEATURE_OFF), if any. */
export const heldOffBy = (path: string): FeatureFlag | undefined =>
	Object.entries(GATED_MOUNTS).find(
		([mount, flag]) =>
			(path === mount || path.startsWith(`${mount}/`)) && !featureOn(flag)
	)?.[1];

/**
 * Middleware: 404 for every request under the mount while `flag` is off. Such a
 * mount also stays out of the API reference until its gate is taken away.
 */
export const featureGate = (flag: FeatureFlag) =>
	tagRoute(
		createMiddleware<AppEnv>(async (_c, next) => {
			if (!featureOn(flag)) {
				throw new HttpError(404, "FEATURE_OFF", "Not found");
			}
			await next();
		}),
		{ kind: "flag", listed: false }
	);
