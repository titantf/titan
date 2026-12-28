// Robot raids on guild land. Mounted at /api/farm/raids by ./index.ts. A raid
// is fought as a Farm defence run with mode "raid" (./farm-defence.ts).
//
//   GET  /          today's raids, your part and the weekly guild leaderboard
//   POST /collect   user  collect your rewards (credits, seeds)
import {
	farmRaidsSchema,
	raidCollectedSchema,
} from "@hype/contracts/farm-raid";
import { Hono } from "hono";

import { type AppEnv, currentUser, rateLimit, requireUser } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { farmErrorDocs } from "../services/farm/errors";
import { toObjectId } from "../services/farm/plot";
import { collectRaidRewards, farmRaids } from "../services/farm/raid-state";

const TAGS = ["farm"];

const readLimit = rateLimit({
	key: "farm.raids",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});
const collectLimit = rateLimit({
	key: "farm.raids.collect",
	max: 20,
	windowMs: 60_000,
});

export const farmRaidRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: farmRaidsSchema,
			summary: "Today's raids on guild land and the weekly guild leaderboard",
			tags: TAGS,
		}),
		readLimit,
		async (c) => {
			const user = c.get("user");
			return c.json(
				await farmRaids(user ? toObjectId(user.id) : null, new Date())
			);
		}
	)
	.post(
		"/collect",
		describe({
			errors: farmErrorDocs("guildNothingToCollect", "busy", "profileNotFound"),
			response: raidCollectedSchema,
			summary: "Collect the rewards of raids you helped to hold",
			tags: TAGS,
		}),
		requireUser,
		collectLimit,
		idempotent(),
		async (c) => c.json(await collectRaidRewards(currentUser(c).id))
	);
