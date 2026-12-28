// Titan Farm (`/arcade/farm`). Mounted at /api/farm by ./index.ts. Every rule
// is the server's (services/farm): drips from the server clock, seeds from
// the server's rolls and shop, payouts once per crop inside a transaction.
//
//   GET  /                               user  the player's farm
//   POST /plant { cropId, bed? }         user  plant a seed from the bag
//   POST /water { amount: 1|10|"all", bed? }  user  pour drips into the crops
//   POST /harvest { bed? }               user  collect a ripe crop (credits, XP, maybe seed/item)
//   POST /seeds/buy { cropId, quantity } user  Seed Shop (credits)
//   POST /land { bed }                   user  buy the next plot of land (credits)
//   POST /buildings { building }         user  buy a farm building (credits)
//   POST /soil { bed, tier }             user  better soil for one bed (credits)
//   POST /idle/collect                   user  collect the ripe crops' idle pay (credits, XP)
//   POST /check-in                       user  daily bonus drips + one seed
//   GET  /friends                        user  friends (follows both ways) and their crops
//   POST /friends/:steamId/water { amount }  user  water a friend's crops
import {
	farmBuildingBuySchema,
	farmCheckInResultSchema,
	farmFriendsSchema,
	farmFriendWaterResultSchema,
	farmFriendWaterSchema,
	farmHarvestRequestSchema,
	farmHarvestResultSchema,
	farmIdleResultSchema,
	farmLandBuyResultSchema,
	farmLandBuySchema,
	farmPlantResultSchema,
	farmPlantSchema,
	farmSeedBuyResultSchema,
	farmSeedBuySchema,
	farmSoilBuySchema,
	farmStateSchema,
	farmWaterResultSchema,
	farmWaterSchema,
} from "@hype/contracts/farm";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { farmErrorDocs } from "../services/farm/errors";
import {
	buyFarmBuilding,
	buyFarmLand,
	buyFarmSeeds,
	buyFarmSoil,
	checkInFarm,
	collectFarmIdle,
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
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const farmRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			errors: farmErrorDocs("profileNotFound"),
			response: farmStateSchema,
			summary: "Your farm: drips, crops, seeds, check-in and the weekly cap",
			tags: TAGS,
		}),
		requireUser,
		async (c) => c.json(await getFarm(currentUser(c).id))
	)
	.post(
		"/plant",
		describe({
			errors: farmErrorDocs("fieldInUse", "noBed", "noSeed"),
			response: farmPlantResultSchema,
			summary: "Plant a seed from your bag in an empty bed",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		validate("json", farmPlantSchema),
		async (c) => {
			const { bed, cropId } = c.req.valid("json");
			return c.json(await plantFarm(currentUser(c).id, cropId, { bed }));
		}
	)
	.post(
		"/water",
		describe({
			errors: farmErrorDocs("noCrop", "alreadyRipe", "noDrips"),
			response: farmWaterResultSchema,
			summary:
				"Water one bed, or every crop that needs it, with 1, 10 or all the drips",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		validate("json", farmWaterSchema),
		async (c) => {
			const { amount, bed } = c.req.valid("json");
			return c.json(await waterFarm(currentUser(c).id, amount, { bed }));
		}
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
		validate("json", farmHarvestRequestSchema),
		async (c) =>
			c.json(
				await harvestFarm(currentUser(c).id, { bed: c.req.valid("json").bed })
			)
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
		"/land",
		describe({
			errors: [
				...farmErrorDocs("landNotForSale", "profileNotFound"),
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: farmLandBuyResultSchema,
			summary: "Buy the next plot of land, one more bed, with credits",
			tags: TAGS,
		}),
		requireUser,
		shopLimit,
		idempotent(),
		validate("json", farmLandBuySchema),
		async (c) =>
			c.json(await buyFarmLand(currentUser(c).id, c.req.valid("json").bed))
	)
	.post(
		"/buildings",
		describe({
			errors: [
				...farmErrorDocs("buildingNotForSale", "profileNotFound"),
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: farmLandBuyResultSchema,
			summary: "Buy a building that raises the farm's idle pay with credits",
			tags: TAGS,
		}),
		requireUser,
		shopLimit,
		idempotent(),
		validate("json", farmBuildingBuySchema),
		async (c) =>
			c.json(
				await buyFarmBuilding(currentUser(c).id, c.req.valid("json").building)
			)
	)
	.post(
		"/soil",
		describe({
			errors: [
				...farmErrorDocs("noBed", "soilNotForSale", "profileNotFound"),
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: farmLandBuyResultSchema,
			summary: "Buy better soil for one bed with credits",
			tags: TAGS,
		}),
		requireUser,
		shopLimit,
		idempotent(),
		validate("json", farmSoilBuySchema),
		async (c) => {
			const { bed, tier } = c.req.valid("json");
			return c.json(await buyFarmSoil(currentUser(c).id, bed, tier));
		}
	)
	.post(
		"/idle/collect",
		describe({
			errors: farmErrorDocs("nothingToCollect", "profileNotFound"),
			response: farmIdleResultSchema,
			summary:
				"Collect what your ripe crops earned, up to the daily and weekly limits",
			tags: TAGS,
		}),
		requireUser,
		farmLimit,
		idempotent(),
		async (c) => c.json(await collectFarmIdle(currentUser(c).id))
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
		async (c) => {
			const { id, role } = currentUser(c);
			return c.json(await listFriends(toObjectId(id), new Date(), role));
		}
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
				"Water a friend's crops with your own drips (once a day per friend)",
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
					c.req.valid("json").amount,
					{ role: currentUser(c).role }
				)
			)
	);
