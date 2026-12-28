// /api/pets/dex (#3608): the numbers behind the Petdex. ./pets.ts mounts it
// before its /:id. The first two answer the same for everybody, so they never
// read who asks.
import { petSpeciesBySlug } from "@hype/contracts/pets/dex";
import {
	petDexMineResponseSchema,
	petDexResponseSchema,
	petDexSpeciesResponseSchema,
} from "@hype/contracts/pets/dex-schemas";
import type { PetSpecies } from "@hype/contracts/pets/species";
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
import {
	myPetsOf,
	readPetDex,
	readPetDexSpecies,
} from "../services/inventory/pets/dex";
import { cached } from "../services/stats/cache";
import { me } from "./inventory/shared";
import { publicCache } from "./stats/shared";

/** How long one read of the stored numbers is shared. */
const CACHE_MS = 60_000;

const dexReadLimit = publicReadLimit("pets.dex");
const mineReadLimit = rateLimit({
	key: "pets.dex-mine",
	max: 240,
	windowMs: 60_000,
});

const slugParam = z.object({ slug: z.string().min(1).max(64) });

const NO_SPECIES = [{ code: "NOT_FOUND", status: 404 }];

/** The species a path names; 404 when there is none. */
function speciesOf(slug: string): PetSpecies {
	const species = petSpeciesBySlug(slug);
	if (!species) {
		throw notFound("There is no such pet");
	}
	return species;
}

export const petDexRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"How many pets of each species there are, by rarity, and how many players have one. Counted at most once an hour; `species` leaves out the ones nobody has.",
			response: petDexResponseSchema,
			summary: "The Petdex",
			tags: ["inventory"],
		}),
		dexReadLimit,
		async (c) => {
			const dex = await cached("pets:dex", CACHE_MS, readPetDex);
			publicCache(c);
			return c.json(dex);
		}
	)
	.get(
		"/:slug",
		describe({
			description:
				"One species of the Petdex: how many there are, who had the first one and what the Market has. `slug` is its name in small letters with dashes.",
			errors: NO_SPECIES,
			response: petDexSpeciesResponseSchema,
			summary: "One species of the Petdex",
			tags: ["inventory"],
		}),
		dexReadLimit,
		validate("param", slugParam),
		async (c) => {
			const species = speciesOf(c.req.valid("param").slug);
			const page = await cached(`pets:dex:${species.id}`, CACHE_MS, () =>
				readPetDexSpecies(species)
			);
			publicCache(c);
			return c.json(page);
		}
	)
	.get(
		"/:slug/mine",
		describe({
			description:
				"Your own pets of one species, the highest level first, at most 100.",
			errors: NO_SPECIES,
			response: petDexMineResponseSchema,
			summary: "Your pets of one species",
			tags: ["inventory"],
		}),
		requireUser,
		mineReadLimit,
		validate("param", slugParam),
		async (c) =>
			c.json(await myPetsOf(me(c).userId, speciesOf(c.req.valid("param").slug)))
	);
