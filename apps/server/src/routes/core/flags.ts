// Public feature flag reads. Admins switch the registry flags with the admin
// routes; the env switches change only with the server's environment, and
// the `servers` switch with the game server registry.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import {
	featureFlagsResponseSchema,
	featureSwitchesResponseSchema,
} from "@hype/contracts/flags";
import { Hono } from "hono";

import { envSwitches } from "../../lib/feature-gate";
import type { AppEnv } from "../../lib/http";
import { cacheFor } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { getFlags } from "../../services/core/flags";
import { serversLive } from "../../services/servers/servers-live";

export const flagsRoutes = new Hono<AppEnv>()
	/** GET /api/core/flags → { [key]: boolean } for every registered flag (public). */
	.get(
		"/",
		describe({
			response: featureFlagsResponseSchema,
			summary: "Feature flags (every registered flag, on or off)",
			tags: ["core"],
		}),
		async (c) => {
			cacheFor(c, 30);
			return c.json(await getFlags());
		}
	)
	/**
	 * GET /api/core/flags/switches → { factions, guilds, items, servers }:
	 * whether the env switches (lib/feature-gate.ts) let those APIs answer and
	 * whether any game server is registered (services/servers/servers-live.ts),
	 * so clients hide every link to a section that is off or empty (public).
	 */
	.get(
		"/switches",
		describe({
			response: featureSwitchesResponseSchema,
			summary:
				"Feature switches (guilds, factions, item history, server list; on or off)",
			tags: ["core"],
		}),
		async (c) => {
			cacheFor(c, 30);
			const body: FeatureSwitches = {
				...envSwitches(),
				servers: await serversLive(),
			};
			return c.json(body);
		}
	);
