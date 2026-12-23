// Work package: chat
//
// Chat, emotes, LFG, weddings/couples. Mounted at /api/chat. Each sub-router
// lists its endpoints: messages.ts, stream.ts (live), emotes.ts, lfg.ts,
// couples.ts, sponsor.ts.
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { coupleRoutes } from "./couples";
import { emoteRoutes } from "./emotes";
import { lfgRoutes } from "./lfg";
import { messageRoutes } from "./messages";
import { sponsorRoutes } from "./sponsor";
import { streamRoutes } from "./stream";

export const chatRoutes = new Hono<AppEnv>()
	.route("/", messageRoutes)
	.route("/", streamRoutes)
	.route("/", emoteRoutes)
	.route("/", lfgRoutes)
	.route("/", coupleRoutes)
	.route("/", sponsorRoutes);
