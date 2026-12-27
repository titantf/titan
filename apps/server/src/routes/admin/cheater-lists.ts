// Public lists of known cheaters (#2907, services/admin/cheater-lists.ts).
// Mounted at /api/admin by ../admin.ts. Notes for staff: nothing here bans
// anyone, and the player has no route that tells them.
//
//   GET  /cheater-lists             mod   players of ours on a list, and counts
//   GET  /users/:id/cheater-lists   mod   what the lists say about one player
import {
	listedPlayersResponse,
	playerCheaterListsResponse,
} from "@hype/contracts/cheater-lists";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	listListedPlayers,
	playerCheaterLists,
} from "../../services/admin/cheater-lists";
import { idParam, loadTarget } from "./shared";

export const cheaterListRoutes = new Hono<AppEnv>()
	.get(
		"/cheater-lists",
		describe({
			response: listedPlayersResponse,
			summary: "Players on a public list of known cheaters, last played first",
		}),
		requireRole("mod"),
		async (c) => c.json(await listListedPlayers())
	)
	.get(
		"/users/:id/cheater-lists",
		describe({
			response: playerCheaterListsResponse,
			summary: "Whether the public lists of known cheaters name a player",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const { steamId } = await loadTarget(c.req.valid("param").id);
			return c.json(await playerCheaterLists(steamId));
		}
	);
