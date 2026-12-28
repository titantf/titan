// Guild land in the farm world. Mounted at /api/farm/guild-land by
// ./index.ts. Everyone sees the map; the rest is for the signed-in player and
// their own guild (rules: services/farm/guild-land.ts).
//
//   GET  /                       every plot and the guild on it
//   GET  /mine                   user  the land of your guild, your drips and shares
//   POST /buy { number }         user  buy a free plot (guild owner and officers, credits)
//   POST /upkeep { paidUntil }   user  pay one more week (credits)
//   POST /plant { cropId }       user  plant the next crop (guild owner and officers)
//   POST /water { amount }       user  pour your drips into the crop
//   POST /collect                user  collect your shares of ripe crops (credits, XP)
import {
	guildLandBuySchema,
	guildLandCollectedSchema,
	guildLandMapSchema,
	guildLandMineSchema,
	guildLandPaidSchema,
	guildLandPlantedSchema,
	guildLandPlantSchema,
	guildLandUpkeepSchema,
	guildLandWateredSchema,
	guildLandWaterSchema,
} from "@hype/contracts/farm-guild-land";
import { Hono } from "hono";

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
	buyGuildPlot,
	collectGuildShares,
	payGuildUpkeep,
	plantGuildCrop,
	waterGuildCrop,
} from "../services/farm/guild-land";
import { guildLandMap, myGuildLand } from "../services/farm/guild-land-state";
import { toObjectId } from "../services/farm/plot";

const TAGS = ["farm"];

const mapLimit = rateLimit({
	key: "farm.guild-land",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});
const workLimit = rateLimit({
	key: "farm.guild-land.action",
	max: 90,
	windowMs: 60_000,
});
const buyLimit = rateLimit({
	key: "farm.guild-land.buy",
	max: 20,
	windowMs: 60_000,
});

const RANK_TOO_LOW = { code: "GUILD_RANK_TOO_LOW", status: 403 };
const NO_FUNDS = { code: "INSUFFICIENT_FUNDS", status: 400 };

export const farmGuildLandRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: guildLandMapSchema,
			summary: "Every plot of guild land and the guild that owns it",
			tags: TAGS,
		}),
		mapLimit,
		async (c) => c.json(await guildLandMap(new Date()))
	)
	.get(
		"/mine",
		describe({
			errors: farmErrorDocs("profileNotFound"),
			response: guildLandMineSchema,
			summary: "The land of your guild, your drips and your shares",
			tags: TAGS,
		}),
		requireUser,
		async (c) =>
			c.json(await myGuildLand(toObjectId(currentUser(c).id), new Date()))
	)
	.post(
		"/buy",
		describe({
			errors: [
				...farmErrorDocs("noGuild", "guildLandOwned", "guildPlotTaken"),
				RANK_TOO_LOW,
				NO_FUNDS,
			],
			response: guildLandPaidSchema,
			summary: "Buy a free plot of land for your guild with credits",
			tags: TAGS,
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("json", guildLandBuySchema),
		async (c) =>
			c.json(await buyGuildPlot(currentUser(c).id, c.req.valid("json").number))
	)
	.post(
		"/upkeep",
		describe({
			errors: [
				...farmErrorDocs(
					"noGuild",
					"noGuildLand",
					"guildLandChanged",
					"guildUpkeepPaid"
				),
				NO_FUNDS,
			],
			response: guildLandPaidSchema,
			summary: "Pay one more week of upkeep for your guild's land",
			tags: TAGS,
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("json", guildLandUpkeepSchema),
		async (c) =>
			c.json(
				await payGuildUpkeep(currentUser(c).id, c.req.valid("json").paidUntil)
			)
	)
	.post(
		"/plant",
		describe({
			errors: [
				...farmErrorDocs("noGuild", "noGuildLand", "guildCropGrowing"),
				RANK_TOO_LOW,
			],
			response: guildLandPlantedSchema,
			summary: "Plant the next crop on your guild's land",
			tags: TAGS,
		}),
		requireUser,
		workLimit,
		idempotent(),
		validate("json", guildLandPlantSchema),
		async (c) =>
			c.json(
				await plantGuildCrop(currentUser(c).id, c.req.valid("json").cropId)
			)
	)
	.post(
		"/water",
		describe({
			errors: farmErrorDocs(
				"noGuild",
				"noGuildLand",
				"guildNoCrop",
				"guildCropRipe",
				"noDrips"
			),
			response: guildLandWateredSchema,
			summary: "Pour your own drips into your guild's crop",
			tags: TAGS,
		}),
		requireUser,
		workLimit,
		idempotent(),
		validate("json", guildLandWaterSchema),
		async (c) =>
			c.json(
				await waterGuildCrop(currentUser(c).id, c.req.valid("json").amount)
			)
	)
	.post(
		"/collect",
		describe({
			errors: farmErrorDocs("guildNothingToCollect", "busy"),
			response: guildLandCollectedSchema,
			summary: "Collect your shares of ripe guild crops",
			tags: TAGS,
		}),
		requireUser,
		workLimit,
		idempotent(),
		async (c) => c.json(await collectGuildShares(currentUser(c).id))
	);
