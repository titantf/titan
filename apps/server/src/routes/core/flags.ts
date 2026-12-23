// Public feature flag reads. Admins switch the registry flags with the admin
// routes; the factions switch changes only with the server's environment,
// `hud` with TF2's HUD files on this server, `missionTimes` with the first
// ranked mission time and `servers` with the game server registry.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import {
	featureFlagsResponseSchema,
	featureSwitchesResponseSchema,
} from "@hype/contracts/flags";
import { Hono } from "hono";

import { featureOn } from "../../lib/feature-gate";
import { type AppEnv, cacheFor } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { getFlags } from "../../services/core/flags";
import { serversLive } from "../../services/servers/servers-live";
import { missionTimesLive } from "../../services/stats/mission-times";
import { serverHudBase } from "../../services/tf2/hud/base";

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
	 * GET /api/core/flags/switches → { factions, hud, missionTimes, servers }: whether
	 * FACTIONS_API_ENABLED lets /api/factions answer (lib/feature-gate.ts),
	 * whether this server has TF2's HUD files for the HUD builder
	 * (TF2_HUD_BASE_DIR), whether an MvM mission has a ranked time
	 * (services/stats/mission-times.ts) and whether any game server is
	 * registered (services/servers/servers-live.ts), so clients hide every link to a
	 * section that is off or empty (public).
	 */
	.get(
		"/switches",
		describe({
			response: featureSwitchesResponseSchema,
			summary:
				"Feature switches (factions, HUD builder, mission times, server list; on or off)",
			tags: ["core"],
		}),
		async (c) => {
			cacheFor(c, 30);
			const [missionTimes, servers] = await Promise.all([
				missionTimesLive(),
				serversLive(),
			]);
			const body: FeatureSwitches = {
				factions: featureOn("FACTIONS_API_ENABLED"),
				hud: serverHudBase.ready(),
				missionTimes,
				servers,
			};
			return c.json(body);
		}
	);
