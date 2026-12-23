/**
 * Feature flags: schemas of the public reads (`GET /api/core/flags` and
 * `GET /api/core/flags/switches`) and of the admin list and switch. The registry itself is zod-free in
 * ./flag-registry (client bundles import it from there).
 */
import { z } from "zod";

import type { FeatureSwitches } from "./feature-switches";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from "./flag-registry";

export {
	type AdminFeatureFlag,
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	type FeatureFlagDefinition,
	type FeatureFlagKey,
	type FeatureFlags,
	isFeatureFlagKey,
} from "./flag-registry";

const flagKeySchema = z.enum(
	FEATURE_FLAG_KEYS as [FeatureFlagKey, ...FeatureFlagKey[]]
);

/** `GET /api/core/flags` → `{ [key]: boolean }` for every registered flag. */
export const featureFlagsResponseSchema = z.record(flagKeySchema, z.boolean());

/**
 * `GET /api/core/flags/switches` → `{ factions, hud, missionTimes, servers }`:
 * the env switch the API holds factions off with, whether this server has
 * TF2's HUD files, whether an MvM mission has a ranked time, and whether any
 * game server is registered, as on/off booleans only.
 */
export const featureSwitchesResponseSchema = z
	.object({
		factions: z.boolean(),
		hud: z.boolean(),
		missionTimes: z.boolean(),
		servers: z.boolean(),
	})
	.strict() satisfies z.ZodType<FeatureSwitches>;

/** `PUT /api/admin/flags/:key` body. */
export const setFeatureFlagRequestSchema = z.object({ enabled: z.boolean() });
export type SetFeatureFlagRequest = z.infer<typeof setFeatureFlagRequestSchema>;

/** `PUT /api/admin/flags/:key` params: registered keys only. */
export const featureFlagParamSchema = z.object({ key: flagKeySchema });

/** One row of `GET /api/admin/flags` (and the `PUT` answer). */
export const adminFeatureFlagSchema = z.object({
	default: z.boolean(),
	description: z.string(),
	enabled: z.boolean(),
	key: flagKeySchema,
	updatedAt: z.string().nullable(),
	updatedBy: z.string().nullable(),
});

/** `GET /api/admin/flags` → `{ items }`. */
export const adminFeatureFlagsResponseSchema = z.object({
	items: z.array(adminFeatureFlagSchema),
});
