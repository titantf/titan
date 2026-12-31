// /api/weapons (#4586): the Weapondex. Every answer but `found` and `mine` is
// the same for everybody, so those never read who asks.
import type { WeaponDexCard } from "@hype/contracts/weapons/dex";
import {
	weaponDexIdsResponseSchema,
	weaponDexMineResponseSchema,
	weaponDexMissionsResponseSchema,
	weaponDexPageSchema,
	weaponDexResponseSchema,
	weaponDexRobotsResponseSchema,
	weaponRobotsResponseSchema,
} from "@hype/contracts/weapons/dex-schemas";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	notFound,
	publicReadLimit,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { toObjectId } from "../services/farm/plot";
import { cached } from "../services/stats/cache";
import { weaponDexCards } from "../services/weapondex/cards";
import { foundCards } from "../services/weapondex/found";
import { myWeapons } from "../services/weapondex/mine";
import { readWeaponPage, weaponDexCard } from "../services/weapondex/page";
import {
	carriedCards,
	robotNames,
	weaponDexMissions,
	weaponRobots,
} from "../services/weapondex/robots";
import { me } from "./inventory/shared";
import { publicCache } from "./stats/shared";

/** How long one read of a page or of a player's weapons is shared. */
const CACHE_MS = 60_000;

const readLimit = publicReadLimit("weapons.dex");
const mineLimit = rateLimit({
	key: "weapons.dex-mine",
	max: 240,
	windowMs: 60_000,
});

const word = z.string().trim().max(128).optional();
const slugParam = z.object({ slug: z.string().min(1).max(64) });
const robotQuery = z.object({ map: word, mission: word, robot: word });
const robotsQuery = robotQuery.extend({
	drops: z.literal("yes").optional(),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const nameQuery = z.object({ q: z.string().trim().max(64).default("") });

const NO_WEAPON = [{ code: "NOT_FOUND", status: 404 }];

/** The weapon a path names; 404 when the Weapondex has none. */
async function weaponOf(slug: string): Promise<WeaponDexCard> {
	const card = await weaponDexCard(slug);
	if (!card) {
		throw notFound("There is no such weapon");
	}
	return card;
}

export const weaponRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"Every weapon that can be found, unboxed or that a robot of a mission in play carries, once each, by TF2's number of it. `obtainable` is false for a weapon that only robots have and none can drop.",
			response: weaponDexResponseSchema,
			summary: "The Weapondex",
			tags: ["inventory"],
		}),
		readLimit,
		async (c) => {
			const weapons = await weaponDexCards();
			publicCache(c);
			return c.json({ weapons });
		}
	)
	.get(
		"/missions",
		describe({
			description:
				"The missions in play whose robots the Weapondex knows, and their maps. Missions the servers do not play are left out.",
			response: weaponDexMissionsResponseSchema,
			summary: "Missions of the Weapondex",
			tags: ["inventory"],
		}),
		readLimit,
		async (c) => {
			const missions = await weaponDexMissions();
			publicCache(c);
			return c.json(missions);
		}
	)
	.get(
		"/robots",
		describe({
			description:
				"Names of mission robots with `q` in them, at most 30; those that start with it come first.",
			response: weaponDexRobotsResponseSchema,
			summary: "Find a mission robot by name",
			tags: ["inventory"],
		}),
		readLimit,
		validate("query", nameQuery),
		async (c) => {
			const names = await robotNames(c.req.valid("query").q);
			publicCache(c);
			return c.json({ names });
		}
	)
	.get(
		"/carried",
		describe({
			description:
				"The numbers of the weapons carried by the robots of a `map` or `mission` (their `id` in /api/weapons/missions), or by the robots with a name. More than one of them: robots that match all.",
			response: weaponDexIdsResponseSchema,
			summary: "Weapons some mission robots carry",
			tags: ["inventory"],
		}),
		readLimit,
		validate("query", robotQuery),
		async (c) => {
			const ids = await carriedCards(c.req.valid("query"));
			publicCache(c);
			return c.json({ ids });
		}
	)
	.get(
		"/found",
		describe({
			description:
				"The numbers of the weapons you have had at some time, sold or traded away or not.",
			response: weaponDexIdsResponseSchema,
			summary: "Weapons you have found",
			tags: ["inventory"],
		}),
		requireUser,
		mineLimit,
		async (c) => {
			const { userId } = me(c);
			const ids = await cached(`weapondex:found:${userId}`, CACHE_MS, () =>
				foundCards(toObjectId(userId))
			);
			return c.json({ ids });
		}
	)
	.get(
		"/:slug",
		describe({
			description:
				"One weapon: its stats, the random stats it can have with their ranges, every way to get it with its chance, and what the Market has. `slug` is its name in small letters with dashes.",
			errors: NO_WEAPON,
			response: weaponDexPageSchema,
			summary: "One weapon of the Weapondex",
			tags: ["inventory"],
		}),
		readLimit,
		validate("param", slugParam),
		async (c) => {
			const card = await weaponOf(c.req.valid("param").slug);
			const page = await cached(`weapondex:page:${card.id}`, CACHE_MS, () =>
				readWeaponPage(card)
			);
			publicCache(c);
			return c.json(page);
		}
	)
	.get(
		"/:slug/robots",
		describe({
			description:
				"The robots of the missions in play that carry a weapon, 24 on a page, with its stats on them, the waves they come in and the chance that they drop it. `drops=yes` leaves out the ones that never do.",
			errors: NO_WEAPON,
			response: weaponRobotsResponseSchema,
			summary: "Mission robots with a weapon",
			tags: ["inventory"],
		}),
		readLimit,
		validate("param", slugParam),
		validate("query", robotsQuery),
		async (c) => {
			const { id } = await weaponOf(c.req.valid("param").slug);
			const { drops, ...query } = c.req.valid("query");
			const robots = await weaponRobots(id, {
				...query,
				drops: drops === "yes",
			});
			publicCache(c);
			return c.json(robots);
		}
	)
	.get(
		"/:slug/mine",
		describe({
			description: "Your own copies of a weapon, the newest first, at most 60.",
			errors: NO_WEAPON,
			response: weaponDexMineResponseSchema,
			summary: "Your copies of a weapon",
			tags: ["inventory"],
		}),
		requireUser,
		mineLimit,
		validate("param", slugParam),
		async (c) => {
			const { id } = await weaponOf(c.req.valid("param").slug);
			return c.json(await myWeapons(toObjectId(me(c).userId), id));
		}
	);
