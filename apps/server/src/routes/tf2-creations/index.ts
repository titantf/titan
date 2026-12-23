// TF2 creations: what players make with the TF2 tools and keep on their
// account. Mounted at /api/tf2/creations by ../index.ts. Saved loadouts and
// MvM missions are the kinds (./routes.ts lists the routes of a kind); a
// mission can also be sent to staff for review (./mission-submissions.ts).
import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import { missionContract } from "@hype/contracts/tf2-creations/mission";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	loadoutService,
	missionService,
} from "../../services/tf2/creations/kinds";
import { playerMissionSubmissionRoutes } from "./mission-submissions";
import { creationRoutes } from "./routes";

export const tf2CreationsRoutes = new Hono<AppEnv>()
	.route(
		`/${loadoutContract.path}`,
		creationRoutes(loadoutContract, loadoutService)
	)
	.route(
		`/${missionContract.path}`,
		creationRoutes(missionContract, missionService)
	)
	.route(`/${missionContract.path}`, playerMissionSubmissionRoutes);
