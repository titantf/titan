// The schema of ./copy-view as the API sends it. In a file of its own, so the
// pages that draw a pet do not load zod.
import { z } from "zod";

import { PET_HUNGER } from "./care";
import type { PetCopyView } from "./copy-view";
import { PET_GENDERS } from "./gender";
import { PET_MOODS, PET_PERKS, PET_RARITIES } from "./genes";

/** What a pet fights other pets with (./battle-stats). */
export const petStatsSchema = z.object({
	attack: z.number().int(),
	defence: z.number().int(),
	health: z.number().int(),
});

export const petCopySchema = z.object({
	/** ISO time it hatched. */
	born: z.string(),
	/** Tint "RRGGBB"; "" for none. */
	colour: z.string(),
	/** Particle system on it; "" for none. */
	effect: z.string(),
	gender: z.enum(PET_GENDERS),
	/** 1 for a pet nobody bred. */
	generation: z.number().int(),
	/** ISO time it is no longer a baby; null for one that never was. */
	grownAt: z.string().nullable(),
	hunger: z.enum(PET_HUNGER),
	level: z.number().int(),
	/** Litters it had. */
	litters: z.number().int(),
	mood: z.enum(PET_MOODS),
	/** The name its owner gave it; "" for none. */
	name: z.string(),
	/** Item serials of its parents. */
	parents: z.array(z.number().int()),
	/** Its perks when it is fed, in tenths of a percent. */
	perks: z.array(
		z.object({ key: z.enum(PET_PERKS), tenths: z.number().int() })
	),
	rarity: z.enum(PET_RARITIES),
	/** ISO time it can breed again; null for one that need not rest. */
	restsUntil: z.string().nullable(),
	/** Percent of the species' normal size. */
	size: z.number(),
	/** Skin number of the model. */
	skin: z.number().int(),
	/** Its number in pets.cfg. */
	species: z.number().int(),
	speciesName: z.string(),
	stats: petStatsSchema,
	/** The words of the earned title it wears; "" for none. */
	title: z.string(),
}) satisfies z.ZodType<PetCopyView>;
