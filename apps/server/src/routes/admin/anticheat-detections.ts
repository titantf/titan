// What the anti-cheat saw a player do (#2911,
// services/admin/anticheat-detections.ts). Mounted at /api/admin by ../admin.ts.
//
//   GET /users/:id/anticheat-detections   mod   newest first, one row per server and case
//   GET /anticheat-detections/:steamId    mod   the same by Steam account, also without a
//                                               titan.tf account (#6454)
import { anticheatDetectionsResponse } from "@hype/contracts/anticheat-detections";
import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	listPlayerDetections,
	listSteamDetections,
} from "../../services/admin/anticheat-detections";
import { idParam, loadTarget } from "./shared";

export const anticheatDetectionRoutes = new Hono<AppEnv>()
	.get(
		"/users/:id/anticheat-detections",
		describe({
			response: anticheatDetectionsResponse,
			summary: "What the anti-cheat saw a player do, newest first",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const target = await loadTarget(c.req.valid("param").id);
			return c.json(await listPlayerDetections(target));
		}
	)
	.get(
		"/anticheat-detections/:steamId",
		describe({
			response: anticheatDetectionsResponse,
			summary: "What the anti-cheat saw a Steam account do, newest first",
		}),
		requireRole("mod"),
		validate("param", z.object({ steamId: steamId64Schema })),
		async (c) => c.json(await listSteamDetections(c.req.valid("param").steamId))
	);
