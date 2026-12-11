// The free starter Chat Bubbles (owner seq 2286): every player may take them
// once. The service writes the claim and the copies in one transaction under
// a unique index, so a repeated or concurrent claim grants nothing.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireUser } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	claimStarterBubbles,
	hasClaimedStarterBubbles,
} from "../../services/inventory";
import { itemActionLimit, me } from "./shared";

export const chatBubbleRoutes = new Hono<AppEnv>()
	.get(
		"/chat-bubbles/starters",
		describe({
			response: z.object({ claimed: z.boolean() }),
			summary: "Whether you took your free chat bubbles",
			tags: ["inventory"],
		}),
		requireUser,
		async (c) => c.json({ claimed: await hasClaimedStarterBubbles(me(c)) })
	)
	.post(
		"/chat-bubbles/starters",
		describe({
			description:
				"Gives the signed-in player one copy of each free starter Chat Bubble, once per player.",
			errors: [
				{ code: "ALREADY_CLAIMED", status: 409 },
				{ code: "STARTERS_MISSING", status: 404 },
			],
			response: z.object({ granted: z.array(z.string()) }),
			summary: "Take your free chat bubbles",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		async (c) => c.json(await claimStarterBubbles(me(c)))
	);
