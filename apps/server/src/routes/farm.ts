// Titan Farm (`/arcade/farm`). Mounted at /api/farm by ./index.ts. Every rule
// is the server's (services/farm): drips from the server clock, seeds from
// the server's rolls and shop, payouts once per crop inside a transaction.
//
//   GET  /                               user  the player's farm
//   POST /plant { cropId }               user  plant a seed from the bag
//   POST /water { amount: 1|10|"all" }   user  pour drips into the crop
//   POST /harvest                        user  collect a ripe crop (credits, XP, maybe seed/item)
//   POST /seeds/buy { cropId, quantity } user  Seed Shop (credits)
//   POST /check-in                       user  daily bonus drips + one seed
//   GET  /friends                        user  friends (follows both ways) and their crops
//   POST /friends/:steamId/water { amount }  user  water a friend's crop
import {
	farmCheckInResultSchema,
	farmFriendsSchema,
	farmFriendWaterResultSchema,
	farmFriendWaterSchema,
	farmHarvestResultSchema,
	farmPlantResultSchema,
	farmPlantSchema,
	farmSeedBuyResultSchema,
	farmSeedBuySchema,
	farmStateSchema,
	farmWaterResultSchema,
	farmWaterSchema,
} from "@hype/contracts/farm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { farmErrorDocs } from "../services/farm/errors";
import {
	buyFarmSeeds,
	checkInFarm,
	getFarm,
	harvestFarm,
	plantFarm,
	waterFarm,
	waterFarmFriend,
} from "../services/farm/farm";
import { listFriends } from "../services/farm/friends";
import { toObjectId } from "../services/farm/plot";

const TAGS = ["farm"];

/** One bucket for every farm mutation of a player. */
const farmLimit = rateLimit({ key: "farm.action", max: 90, windowMs: 60_000 });
const shopLimit = rateLimit({ key: "farm.shop", max: 20, windowMs: 60_000 });
const friendLimit = rateLimit({
	key: "farm.friend",
	max: 20,
	windowMs: 60_000,
});

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/u, "Invalid SteamID64"),
});

export const farmRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			errors: farmErrorDocs("profileNotFound"),
			response: farmStateSchema,
			summary: "Your farm: drips, crop, seeds, check-in and the weekly cap",
			tags: TAGS,
		}),
		requireUser,
		async (c) => c.json(await getFarm(currentUser(c).id))
	)
	.post(
		"/plant",
		describe({
			errors: farmErrorDocs("fieldInUse", "noSeed"),
			response: farmPlantResultSchema,
			summary: "Plant a seed from your bag in the empty field",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		validate("json", farmPlantSchema),
		async (c) =>
			c.json(await plantFarm(currentUser(c).id, c.req.valid("json").cropId))
	)
	.post(
		"/water",
		describe({
			errors: farmErrorDocs("noCrop", "alreadyRipe", "noDrips"),
			response: farmWaterResultSchema,
			summary: "Water your crop with 1, 10 or all the drips it needs",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		validate("json", farmWaterSchema),
		async (c) =>
			c.json(await waterFarm(currentUser(c).id, c.req.valid("json").amount))
	)
	.post(
		"/harvest",
		describe({
			errors: farmErrorDocs("noCrop", "notRipe"),
			response: farmHarvestResultSchema,
			summary:
				"Harvest a ripe crop for credits (weekly cap), XP and a chance of a seed or item",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		async (c) => c.json(await harvestFarm(currentUser(c).id))
	)
	.post(
		"/seeds/buy",
		describe({
			errors: [
				...farmErrorDocs("profileNotFound"),
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: farmSeedBuyResultSchema,
			summary: "Buy seeds in the Seed Shop with credits",
			tags: TAGS,
		}),
		requireUser,
		shopLimit,
		idempotent(),
		validate("json", farmSeedBuySchema),
		async (c) => {
			const { cropId, quantity } = c.req.valid("json");
			return c.json(await buyFarmSeeds(currentUser(c).id, cropId, quantity));
		}
	)
	.post(
		"/check-in",
		describe({
			errors: farmErrorDocs("alreadyCheckedIn"),
			response: farmCheckInResultSchema,
			summary: "Daily check-in: bonus drips and one seed, once per UTC day",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		async (c) => c.json(await checkInFarm(currentUser(c).id))
	)
	.get(
		"/friends",
		describe({
			response: farmFriendsSchema,
			summary: "Your friends (follows both ways) and their crops",
			tags: TAGS,
		}),
		requireUser,
		async (c) =>
			c.json(await listFriends(toObjectId(currentUser(c).id), new Date()))
	)
	.post(
		"/friends/:steamId/water",
		describe({
			errors: farmErrorDocs(
				"cannotWaterSelf",
				"notFriends",
				"friendTooNew",
				"friendLimit",
				"alreadyWateredFriend",
				"friendNoCrop",
				"noDrips",
				"playerNotFound"
			),
			response: farmFriendWaterResultSchema,
			summary:
				"Water a friend's crop with your own drips (once a day per friend)",
			tags: TAGS,
		}),
		requireUser,
		friendLimit,
		idempotent(),
		validate("param", steamIdParam),
		validate("json", farmFriendWaterSchema),
		async (c) =>
			c.json(
				await waterFarmFriend(
					currentUser(c).id,
					c.req.valid("param").steamId,
					c.req.valid("json").amount
				)
			)
	);
