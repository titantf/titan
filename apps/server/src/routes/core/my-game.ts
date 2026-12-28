// The server the player's TF2 is on (/api/core/me/game, #1319). The launcher asks
// while TF2 runs; services/core/my-game.ts says where the answer comes from.
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { myGame } from "../../services/core/my-game";
import { withoutDownServer } from "../../services/social/down-server";

const myGameResponse = z.object({
	address: z
		.string()
		.nullable()
		.describe("host:port; null when hidden by Steam or on no server"),
	server: z.string().nullable().describe("The name of one of our servers"),
	state: z.enum(["menu", "server", "unknown"]),
});

export const myGameRoutes = new Hono<AppEnv>()
	/** GET /api/core/me/game → { address, server, state }, for this player only. */
	.get(
		"/",
		describe({
			response: myGameResponse,
			summary: "The server your TF2 is on",
		}),
		requireUser,
		rateLimit({ key: "core.my-game", max: 60, windowMs: 60_000 }),
		async (c) => {
			const profile = c.get("profile");
			return c.json(
				await myGame(
					profile ? await withoutDownServer(profile) : null,
					currentUser(c).steamId as string | null | undefined
				)
			);
		}
	);
