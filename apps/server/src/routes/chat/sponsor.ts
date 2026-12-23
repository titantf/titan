// GET /api/chat/sponsor (titantf/titan#99): the labelled sponsor line above
// the message box of the chat page. `line` is null when none runs, and for
// signed-out visitors, Titan+ members and players under 18.
import { sponsorSlotSchema } from "@hype/contracts/sponsor-lines";
import { Hono } from "hono";

import { ageBracketOf } from "../../lib/age-gate";
import type { AppEnv } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { sponsorLineFor } from "../../services/chat/sponsor-lines";
import { viewerOf } from "./context";

export const sponsorRoutes = new Hono<AppEnv>().get(
	"/sponsor",
	describe({
		response: sponsorSlotSchema,
		summary: "The chat page's sponsor line for this viewer, or null",
	}),
	async (c) => {
		c.header("cache-control", "no-store");
		const viewer = viewerOf(c);
		const line = viewer
			? await sponsorLineFor("site", {
					ageBracket: ageBracketOf(c.get("user")),
					plusUntil: viewer.plusUntil,
				})
			: null;
		return c.json({ line });
	}
);
