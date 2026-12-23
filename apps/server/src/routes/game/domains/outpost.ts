// Game domain router: outpost (#1372, #1379). Mounted by ../index.ts at
// /api/game/v1 behind the Bearer server-token middleware.
//
//   GET /outpost               listings of the Outpost, newest or bumped first:
//                              `!outpost`, `!trade` and the Titan+ trade ads
//   GET /outpost/:kind/:id     one open listing in full, for its details menu
//
// Public board data only, the same a visitor sees on the website. The plugin
// keeps each answer for some seconds, so 240 reads a minute is generous.
import {
	OutpostListingParam,
	OutpostListingResponse,
	OutpostListQuery,
	OutpostListResponse,
} from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { outpostListing } from "../../../services/game/outpost/listing";
import { listOutpost } from "../../../services/game/outpost/outpost";
import { type GameEnv, gameServer, perServerLimit } from "../auth";

export const outpostGameRoutes = new Hono<GameEnv>()
	.get(
		"/outpost",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: OutpostListResponse,
			summary: "Open Outpost listings, Titan and TF2 items (for !outpost)",
			tags: ["game"],
		}),
		perServerLimit("game.outpost", 240),
		validate("query", OutpostListQuery),
		async (c) =>
			c.json(await listOutpost(c.req.valid("query"), gameServer(c)._id))
	)
	.get(
		"/outpost/:kind/:id",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: OutpostListingResponse,
			summary: "One open Outpost listing in full (for !outpost and !trade)",
			tags: ["game"],
		}),
		perServerLimit("game.outpostListing", 240),
		validate("param", OutpostListingParam),
		async (c) => {
			const { id, kind } = c.req.valid("param");
			return c.json(await outpostListing(kind, id));
		}
	);
