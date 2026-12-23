// /api/me/strikes: the signed-in player's own strikes (#221), newest first,
// also the ones staff took back. No staff names and no evidence. A banned
// player reads it too, for the ban screen (../../lib/ban-gate.ts).
import { ownStrikesResponse } from "@hype/contracts/strikes";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { ownStrikes } from "../../services/admin/strike-views";

const readLimit = rateLimit({
	key: "me.strikes.read",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

export const ownStrikeRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		description:
			"Every strike on the account, newest first, with the count that is active and the number that makes a permanent ban.",
		errors: [{ code: "VALIDATION_ERROR", status: 400 }],
		response: ownStrikesResponse,
		summary: "Your strikes",
		tags: ["me"],
	}),
	requireUser,
	readLimit,
	validate("query", noQuerySchema),
	async (c) => c.json(await ownStrikes(currentUser(c).id))
);
