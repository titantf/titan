// /api/pets (#1608): the pets of the signed-in player, hatching, feeding and
// naming them, giving them titles (#1949), the look of the pet (#366), what an egg can give, and one pet
// for everyone. The services in ../services/inventory/pets decide everything; feeding, naming and
// titles in game use the same ones. Hatching is a random opening: ./index.ts asks for the stored
// 18+ answer first, as for chests.
import { BULK_MAX } from "@hype/contracts/bulk-jobs";
import { eggsJobStartSchema } from "@hype/contracts/bulk-jobs-schemas";
import {
	feedPetRequestSchema,
	feedPetResponseSchema,
	hatchPetRequestSchema,
	hatchPetResponseSchema,
	petBookResponseSchema,
	petLooksResponseSchema,
	petOddsQuerySchema,
	petOddsResponseSchema,
	petsResponseSchema,
	publicPetResponseSchema,
	releasePetResponseSchema,
	renamePetRequestSchema,
	renamePetResponseSchema,
	setPetLookRequestSchema,
	setPetLookResponseSchema,
	setPetTitleRequestSchema,
	setPetTitleResponseSchema,
} from "@hype/contracts/pets/api-schemas";
import { ProfileModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	notFound,
	objectId,
	type ProfileDoc,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { startEggsJob } from "../services/bulk-jobs/start";
import { petBook } from "../services/inventory/pets/book";
import { renamePet } from "../services/inventory/pets/care";
import { hatchEgg } from "../services/inventory/pets/hatch";
import { myPets, publicPet } from "../services/inventory/pets/list";
import { petLooks, setPetLook } from "../services/inventory/pets/look";
import { petOdds } from "../services/inventory/pets/odds";
import { releasePet } from "../services/inventory/pets/release";
import { feedOnSite } from "../services/inventory/pets/site";
import { setPetTitle } from "../services/inventory/pets/titles";
import {
	idParam,
	itemActionLimit,
	me,
	visibleInventoryOwner,
	visibleOwner,
} from "./inventory/shared";
import { petDexRoutes } from "./pets-dex";
import { petMineRoutes } from "./pets-mine";

const ITEM_NOT_FOUND = { code: "ITEM_NOT_FOUND", status: 404 };

const pageQuery = z.object({
	page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** Hand-picked eggs in one request; it has to fit the body limit. */
const CHOSEN_MAX = 5000;

const readLimit = rateLimit({ key: "pets.read", max: 240, windowMs: 60_000 });

export const petsRoutes = new Hono<AppEnv>()
	.get(
		"/odds",
		describe({
			description:
				"What a pet egg can give, in percent, from the numbers the roll itself uses. `egg` is the `function` of the egg's item; without it these are the odds of the Pet Egg the shop sells.",
			response: petOddsResponseSchema,
			summary: "Odds of a pet egg",
			tags: ["inventory"],
		}),
		readLimit,
		validate("query", petOddsQuerySchema),
		(c) => c.json(petOdds(c.req.valid("query").egg))
	)
	.get(
		"/",
		describe({
			description:
				"Your pets, the highest level first, 100 a page, with the one you wear, the player skin it is shown as, and the foods, eggs and pet titles you have. Wrapped presents are left out.",
			response: petsResponseSchema,
			summary: "Your pets",
			tags: ["inventory"],
		}),
		requireUser,
		readLimit,
		validate("query", pageQuery),
		async (c) =>
			c.json(
				await myPets(
					me(c).userId,
					c.req.valid("query").page,
					currentProfile(c).plusUntil
				)
			)
	)
	.post(
		"/hatch",
		describe({
			description:
				"Uses up one of your pet eggs and gives you the pet that comes out. The odds are at GET /api/pets/odds. Send an Idempotency-Key: a retry with the same key gives the same pet.",
			errors: [
				ITEM_NOT_FOUND,
				{ code: "NOT_AN_EGG", status: 400 },
				{ code: "ITEM_WRAPPED", status: 409 },
				{ code: "ITEM_GONE", status: 409 },
				{
					code: "EGG_NOT_STARTED",
					description: "A special egg: start it at POST /api/pets/incubator",
					status: 409,
				},
			],
			response: hatchPetResponseSchema,
			summary: "Hatch a pet egg",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("json", hatchPetRequestSchema),
		async (c) => c.json(await hatchEgg(me(c), c.req.valid("json").eggId))
	)
	.post(
		"/hatch/jobs",
		describe({
			description:
				"Hatches many eggs as one press: one saved job that the server carries out, whatever happens to the page. Up to 10 eggs hatch right away and come back in `results`; more hatch in the background (`GET /api/bulk-jobs/:id`). Wrapped eggs are left out, and so are eggs that go in the incubator first. The same `key` again, or a press while another such job runs, answers that job with `started: false`.",
			errors: [
				{
					code: "NO_EGGS",
					description: "No unwrapped egg of this kind",
					status: 400,
				},
			],
			response: eggsJobStartSchema,
			summary: "Hatch pet eggs as one saved job",
			tags: ["inventory"],
		}),
		requireUser,
		rateLimit({ key: "pets.hatch-jobs", max: 60, windowMs: 60_000 }),
		validate(
			"json",
			z.object({
				key: z.string().trim().min(8).max(100),
				pick: z.union([
					z.object({ ids: z.array(objectId).min(1).max(CHOSEN_MAX) }),
					z.object({
						count: z.number().int().min(1).max(BULK_MAX),
						itemId: objectId.optional(),
					}),
				]),
			})
		),
		async (c) => c.json(await startEggsJob(me(c), c.req.valid("json")))
	)
	.get(
		"/look",
		describe({
			description:
				"The player skin your pet is shown as (null: its own look), and every skin a pet can have, with whether you may pick it.",
			response: petLooksResponseSchema,
			summary: "Look of your pet",
			tags: ["inventory"],
		}),
		requireUser,
		readLimit,
		async (c) =>
			c.json(await petLooks(me(c).userId, currentProfile(c).plusUntil))
	)
	.put(
		"/look",
		describe({
			description:
				"Shows the pet you wear, whichever one it is, as a player skin you may use. null gives it its own look back.",
			errors: [
				{ code: "INVALID_LOOK", status: 400 },
				{ code: "PLUS_REQUIRED", status: 403 },
			],
			response: setPetLookResponseSchema,
			summary: "Change the look of your pet",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("json", setPetLookRequestSchema),
		async (c) =>
			c.json(
				await setPetLook(
					me(c),
					currentProfile(c).plusUntil,
					c.req.valid("json").look
				)
			)
	)
	.get(
		"/book/:user",
		describe({
			description:
				"The pet book of a player (`me` or a SteamID): every species, rarity and colour, and which of them the player has had, with the Unusual effects they have had. A pet that was sold or traded away still counts; one inside a present they never opened does not.",
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "PRIVATE_INVENTORY", status: 403 },
				{ code: "PRIVATE_PROFILE", status: 403 },
			],
			response: petBookResponseSchema,
			summary: "A player's pet book",
			tags: ["inventory"],
		}),
		readLimit,
		validate("param", z.object({ user: z.string().min(1).max(64) })),
		async (c) => {
			const { owner, profile } = await visibleInventoryOwner(
				c,
				c.req.valid("param").user
			);
			return c.json({ ...(await petBook(profile.userId)), owner });
		}
	)
	.route("/dex", petDexRoutes)
	.route("/mine", petMineRoutes)
	.get(
		"/:id",
		describe({
			description:
				"One pet and its owner, for everyone. How hungry it is stays with its owner.",
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "PRIVATE_INVENTORY", status: 403 },
				{ code: "PRIVATE_PROFILE", status: 403 },
			],
			response: publicPetResponseSchema,
			summary: "One pet",
			tags: ["inventory"],
		}),
		readLimit,
		validate("param", idParam),
		async (c) => {
			const found = await publicPet(c.req.valid("param").id);
			const owner =
				found &&
				(await ProfileModel.findOne({
					userId: found.userId,
				}).lean<ProfileDoc>());
			if (!(found && owner)) {
				throw notFound("This pet does not exist.");
			}
			visibleOwner(c, owner);
			return c.json({
				owner: {
					avatar: owner.avatar ?? "",
					name: owner.name,
					steamId: owner.steamId,
				},
				pet: found.pet,
			});
		}
	)
	.post(
		"/:id/feed",
		describe({
			description:
				"Gives one of your pets one food you have. A full pet refuses it and the food is kept.",
			errors: [
				ITEM_NOT_FOUND,
				{ code: "NOT_OWNED", status: 409 },
				{ code: "PET_FULL", status: 409 },
			],
			response: feedPetResponseSchema,
			summary: "Feed a pet",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", feedPetRequestSchema),
		async (c) =>
			c.json(
				await feedOnSite(
					me(c),
					c.req.valid("param").id,
					c.req.valid("json").food
				)
			)
	)
	.post(
		"/:id/release",
		describe({
			description:
				"Lets one of your pets go for good. It keeps its name, level and family, and turns up on a game server later: the first player who wins it over keeps it. Your favourites, and a pet that is worn, resting, listed or in a trade, stay with you.",
			errors: [
				ITEM_NOT_FOUND,
				{ code: "FAVOURITE", status: 409 },
				{ code: "PET_WORN", status: 409 },
				{ code: "RESTING", status: 409 },
				{ code: "PET_IN_TRADE", status: 409 },
				{ code: "ITEM_ON_HOLD", status: 409 },
			],
			response: releasePetResponseSchema,
			summary: "Release a pet",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json({ released: await releasePet(me(c), c.req.valid("param").id) })
	)
	.put(
		"/:id/name",
		describe({
			description: "Names one of your pets. An empty name takes it off.",
			errors: [
				ITEM_NOT_FOUND,
				{ code: "INVALID_NAME", status: 400 },
				{ code: "NAME_NOT_ALLOWED", status: 400 },
			],
			response: renamePetResponseSchema,
			summary: "Name a pet",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", renamePetRequestSchema),
		async (c) =>
			c.json({
				pet: await renamePet(
					me(c),
					c.req.valid("param").id,
					c.req.valid("json").name
				),
			})
	)
	.put(
		"/:id/title",
		describe({
			description:
				"Gives one of your pets a title: one of your pet titles (`id`), which leaves the pet it was on, or one the pet earned (`earned`). With both null it takes the title off.",
			errors: [
				ITEM_NOT_FOUND,
				{ code: "NOT_A_PET_TITLE", status: 400 },
				{ code: "TITLE_NOT_EARNED", status: 409 },
				{ code: "ITEM_WRAPPED", status: 409 },
			],
			response: setPetTitleResponseSchema,
			summary: "Give a pet a title",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", setPetTitleRequestSchema),
		async (c) =>
			c.json({
				pet: await setPetTitle(
					me(c),
					c.req.valid("param").id,
					c.req.valid("json")
				),
			})
	);
