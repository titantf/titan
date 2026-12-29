// /api/pets/mine (#4585): the pets that are somewhere else, and what the My
// pets page does with several pets at once. ./pets.ts mounts it before its
// /:id. Feeding and selling several are saved jobs, so a refresh loses nothing
// and the same press never counts twice.
import { bulkJobStartSchema } from "@hype/contracts/bulk-jobs-schemas";
import {
	awayPetsResponseSchema,
	favouritePetsRequestSchema,
	favouritePetsResponseSchema,
	feedPetsJobRequestSchema,
	sellPetsJobRequestSchema,
} from "@hype/contracts/pets/mine-schemas";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireUser, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import {
	startFeedPetsJob,
	startSellPetsJob,
} from "../services/bulk-jobs/start";
import { fillRandomSlotsFromWebsite } from "../services/game/items/rolls";
import { awayPets } from "../services/inventory/pets/away";
import { favouritePets } from "../services/inventory/pets/favourite";
import { itemActionLimit, me } from "./inventory/shared";

const readLimit = rateLimit({
	key: "pets.mine",
	max: 240,
	windowMs: 60_000,
});
const jobLimit = rateLimit({
	key: "pets.mine-jobs",
	max: 60,
	windowMs: 60_000,
});

export const petMineRoutes = new Hono<AppEnv>()
	.get(
		"/away",
		describe({
			description:
				"Your pets that are not in your inventory but still yours: on an expedition, in a stadium, on the Market or in an auction, with where they are and until when.",
			response: awayPetsResponseSchema,
			summary: "Your pets that are away",
			tags: ["inventory"],
		}),
		requireUser,
		readLimit,
		async (c) => c.json(await awayPets(me(c).userId))
	)
	.post(
		"/favourite",
		describe({
			description:
				"Marks several of your pets as favourites, or takes the mark off. `updated` is how many of them you have.",
			response: favouritePetsResponseSchema,
			summary: "Favourite several pets",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		validate("json", favouritePetsRequestSchema),
		async (c) => {
			const owner = me(c);
			const result = await favouritePets(owner, c.req.valid("json"));
			// A Random slot draws from the favourites.
			await fillRandomSlotsFromWebsite(owner);
			return c.json(result);
		}
	)
	.post(
		"/feed-jobs",
		describe({
			description:
				"Gives each of these pets one meal as one saved job that the server carries out: its favourite food when you have some, else the one that wastes least. Full pets, and pets there is no food left for, are skipped and use nothing up. The same `key` again, or a press while another such job runs, answers that job with `started: false`.",
			response: bulkJobStartSchema,
			summary: "Feed several pets as one saved job",
			tags: ["inventory"],
		}),
		requireUser,
		jobLimit,
		validate("json", feedPetsJobRequestSchema),
		async (c) => c.json(await startFeedPetsJob(me(c), c.req.valid("json")))
	)
	.post(
		"/sell-jobs",
		describe({
			description:
				"Puts each of these pets on the Market for its own price in cents, as one saved job that the server carries out. The rules are those of a single listing; favourites and the pet you wear are skipped. The same `key` again, or a press while another such job runs, answers that job with `started: false`.",
			response: bulkJobStartSchema,
			summary: "Sell several pets as one saved job",
			tags: ["inventory"],
		}),
		requireUser,
		jobLimit,
		validate("json", sellPetsJobRequestSchema),
		async (c) => c.json(await startSellPetsJob(me(c), c.req.valid("json")))
	);
