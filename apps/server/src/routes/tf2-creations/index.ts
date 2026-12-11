// TF2 creations: what players make with the TF2 tools and keep on their
// account. Mounted at /api/tf2/creations by ../index.ts. Saved loadouts are
// the one kind (./routes.ts lists the routes of a kind).
import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { loadoutService } from "../../services/tf2/creations/kinds";
import { creationRoutes } from "./routes";

export const tf2CreationsRoutes = new Hono<AppEnv>().route(
	`/${loadoutContract.path}`,
	creationRoutes(loadoutContract, loadoutService)
);
