// Work package: chat
//
// Chat, emotes, weddings/couples. Mounted at /api/chat. Each sub-router
// lists its endpoints: messages.ts, stream.ts (live), emotes.ts,
// couples.ts, sponsor.ts, reads.ts.
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { coupleRoutes } from "./couples";
import { emoteRoutes } from "./emotes";
import { messageRoutes } from "./messages";
import { readRoutes } from "./reads";
import { sponsorRoutes } from "./sponsor";
import { streamRoutes } from "./stream";

export const chatRoutes = new Hono<AppEnv>()
	.route("/", messageRoutes)
	.route("/", streamRoutes)
	.route("/", emoteRoutes)
	.route("/", coupleRoutes)
	.route("/", sponsorRoutes)
	.route("/", readRoutes);
