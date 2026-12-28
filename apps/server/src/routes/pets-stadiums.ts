// Pet stadiums under /api/pets (#3613). ./index.ts mounts this before ./pets,
// whose /:id would take these paths.
import {
	stadiumChallengeRequestSchema,
	stadiumChallengeResponseSchema,
	stadiumDetailSchema,
	stadiumFeedRequestSchema,
	stadiumListQuerySchema,
	stadiumMapParamSchema,
	stadiumPetRequestSchema,
	stadiumsResponseSchema,
} from "@hype/contracts/pets/stadiums-schemas";
import { Hono } from "hono";

import {
	type AppContext,
	type AppEnv,
	currentProfile,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import type { Owner } from "../services/inventory";
import { stadiumMap } from "../services/inventory/pets/stadium-maps";
import {
	listStadiums,
	stadiumDetail,
	stadiumFight,
} from "../services/inventory/pets/stadium-views";
import {
	callPetBack,
	challengeStadium,
	feedStadiumPet,
	placePet,
} from "../services/inventory/pets/stadiums";
import { itemActionLimit, me, ownerOf } from "./inventory/shared";

const NOT_FOUND = {
	code: "STADIUM_NOT_FOUND",
	description: "No server plays this map",
	status: 404,
};
const NO_PET = { code: "NO_PET_THERE", status: 409 };
const GO_IN = [
	{ code: "ITEM_NOT_FOUND", status: 404 },
	NOT_FOUND,
	{ code: "BABY", status: 409 },
	{
		code: "NOT_ON_MAP",
		description: "You have to be on this map on a Titan server",
		status: 409,
	},
	{ code: "PET_IN_TRADE", status: 409 },
	{
		code: "STADIUM_BARRED",
		description: "You lost this stadium a short time ago",
		status: 409,
	},
	{ code: "STADIUM_BUSY", status: 409 },
	{
		code: "STADIUM_LIMIT",
		description: "You or your guild hold the most stadiums already",
		status: 409,
	},
	{ code: "TOO_HUNGRY", status: 409 },
];

const readLimit = rateLimit({
	key: "pets.stadiums-read",
	max: 240,
	windowMs: 60_000,
});

/** The signed-in player, or null. */
const viewer = (c: AppContext): Owner | null => {
	const profile = c.get("profile");
	return profile ? ownerOf(profile) : null;
};

export const petsStadiumsRoutes = new Hono<AppEnv>()
	.get(
		"/stadiums",
		describe({
			description:
				"The pet stadium of every map in the rotation, the held ones first. Signed in you also get your own ones, the map you are on now and what your pets earned today.",
			response: stadiumsResponseSchema,
			summary: "Pet stadiums",
			tags: ["inventory"],
		}),
		readLimit,
		validate("query", stadiumListQuerySchema),
		async (c) => c.json(await listStadiums(viewer(c), c.req.valid("query")))
	)
	.get(
		"/stadiums/:map",
		describe({
			description:
				"One stadium: the pets in it, its last battles and who held it before. `map` can have a version, such as `pl_upward_final1`.",
			errors: [NOT_FOUND],
			response: stadiumDetailSchema,
			summary: "A pet stadium",
			tags: ["inventory"],
		}),
		readLimit,
		validate("param", stadiumMapParamSchema),
		async (c) =>
			c.json(
				await stadiumDetail(viewer(c), stadiumMap(c.req.valid("param").map))
			)
	)
	.post(
		"/stadiums/:map/pets",
		describe({
			description:
				"Put a pet into an empty stadium, or into the one of your guild. You have to be on that map on a Titan server. The pet can't be worn, traded or sent out until it is home.",
			errors: [
				...GO_IN,
				{ code: "PET_THERE", status: 409 },
				{ code: "STADIUM_FULL", status: 409 },
				{
					code: "STADIUM_HELD",
					description: "Others hold it: challenge them",
					status: 409,
				},
			],
			response: stadiumDetailSchema,
			summary: "Put a pet into a stadium",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", stadiumMapParamSchema),
		validate("json", stadiumPetRequestSchema),
		async (c) => {
			const map = stadiumMap(c.req.valid("param").map);
			await placePet(me(c), map, c.req.valid("json").petId);
			return c.json(await stadiumDetail(me(c), map));
		}
	)
	.post(
		"/stadiums/:map/challenge",
		describe({
			description:
				"Fight for a stadium with up to three pets, in this order. Win and your strongest pet that still stands moves in. You have to be on that map on a Titan server.",
			errors: [
				...GO_IN,
				{ code: "STADIUM_EMPTY", status: 409 },
				{ code: "STADIUM_OWN", status: 409 },
				{
					code: "STADIUM_PROTECTED",
					description: "It was taken a moment ago",
					status: 409,
				},
			],
			response: stadiumChallengeResponseSchema,
			summary: "Challenge a stadium",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", stadiumMapParamSchema),
		validate("json", stadiumChallengeRequestSchema),
		async (c) => {
			const map = stadiumMap(c.req.valid("param").map);
			const battle = await challengeStadium(
				me(c),
				map,
				c.req.valid("json").petIds,
				currentProfile(c).name || "another player"
			);
			const [fight, stadium] = await Promise.all([
				stadiumFight(battle),
				stadiumDetail(me(c), map),
			]);
			return c.json({ fight, stadium });
		}
	)
	.post(
		"/stadiums/:map/feed",
		describe({
			description: "Give your pet in a stadium one food you own.",
			errors: [
				NOT_FOUND,
				NO_PET,
				{ code: "PET_FULL", status: 409 },
				{ code: "NOT_OWNED", status: 409 },
			],
			response: stadiumDetailSchema,
			summary: "Feed your pet in a stadium",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", stadiumMapParamSchema),
		validate("json", stadiumFeedRequestSchema),
		async (c) => {
			const map = stadiumMap(c.req.valid("param").map);
			await feedStadiumPet(me(c), map, c.req.valid("json").food);
			return c.json(await stadiumDetail(me(c), map));
		}
	)
	.post(
		"/stadiums/:map/call-back",
		describe({
			description:
				"Bring your pet home. What it earned for its full hours stays yours.",
			errors: [NOT_FOUND, NO_PET],
			response: stadiumDetailSchema,
			summary: "Call your pet back from a stadium",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", stadiumMapParamSchema),
		async (c) => {
			const map = stadiumMap(c.req.valid("param").map);
			await callPetBack(me(c), map);
			return c.json(await stadiumDetail(me(c), map));
		}
	);
