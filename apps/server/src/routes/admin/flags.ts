// Admin console: feature flags (registry `@hype/contracts/flag-registry`,
// overrides in `feature_flags`, services/core/flags.ts).
//
//   GET /flags                   admin   every registered flag with its default and last switch
//   PUT /flags/:key { enabled }  admin   switch one on or off (staff log, Idempotency-Key)
//
// Admin+ like the site alerts and promos (content.ts): a flag hides a whole
// feature for everyone. The public read is GET /api/core/flags.
import {
	adminFeatureFlagSchema,
	adminFeatureFlagsResponseSchema,
	featureFlagParamSchema,
	setFeatureFlagRequestSchema,
} from "@hype/contracts/flags";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { currentUser, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { logStaffAction } from "../../services/admin/logs";
import { listFlags, setFlag } from "../../services/core/flags";
import { actorOf } from "./shared";

export const flagsAdminRoutes = new Hono<AppEnv>()
	/** GET /api/admin/flags: every registered flag (uncached, for the switch page). */
	.get(
		"/flags",
		describe({
			response: adminFeatureFlagsResponseSchema,
			summary: "Feature flags with their defaults and last switch",
		}),
		requireRole("admin"),
		async (c) => c.json({ items: await listFlags() })
	)
	/** PUT /api/admin/flags/:key { enabled }: switch a registered flag. */
	.put(
		"/flags/:key",
		describe({
			response: adminFeatureFlagSchema,
			summary: "Turn a feature flag on or off",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", featureFlagParamSchema),
		validate("json", setFeatureFlagRequestSchema),
		async (c) => {
			const { key } = c.req.valid("param");
			const { enabled } = c.req.valid("json");
			const flag = await setFlag(key, enabled, currentUser(c).id);
			await logStaffAction(
				actorOf(c),
				`turned the ${key} feature flag ${enabled ? "on" : "off"}`
			);
			return c.json(flag);
		}
	);
