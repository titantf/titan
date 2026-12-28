// Game contract — items domain: pets as items (#1608). The worn pet is the
// `pet` object on the Pet slot of the `loadout` section (./items.ts); a player
// feeds, names and titles a pet with the events `items.pet.feed`,
// `items.pet.rename` and `items.pet.title`, and their pets, foods and pet
// titles come from the read `pets` of a player. pets_tf2 only shows what the
// server sends: levels, hunger and perks are never counted in the game.
//
// Moods, genders, perks and foods are pinned to @hype/contracts/pets by a server test;
// this package does not depend on contracts.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { ObjectIdString } from "../common";
import { defineEvent } from "../registry";

export const PET_MOOD_KEYS = [
	"calm",
	"playful",
	"shy",
	"brave",
	"lazy",
	"curious",
] as const;

/** Half and half; it never changes (#2017). */
export const PET_GENDER_KEYS = ["female", "male"] as const;

/** Fed: food above 50. Hungry: 1 to 50. Starving: 0. */
export const PET_HUNGER_KEYS = ["fed", "hungry", "starving"] as const;

export const PET_RARITY_KEYS = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
] as const;

/** Foods, in alphabetical order. */
export const PET_FOOD_ITEM_KEYS = [
	"banana",
	"bread",
	"dalokohs",
	"fishcake",
	"robo_sandvich",
	"sandvich",
	"steak",
] as const;

/** The titles a pet earns by itself (#1949). */
export const PET_EARNED_TITLE_ITEM_KEYS = [
	"level-10",
	"hours-100",
	"first-mythic",
] as const;

/** A perk in tenths of a percent with hunger applied: 45 is 4.5 %. */
const PerkTenths = z.number().int().min(1).max(100).optional();

/**
 * What the worn pet gives now; a perk it does not have is left out, and all
 * together are never above 100 (10 %). Nothing counts while its owner is AFK.
 */
export const PetPerksSchema = z.object({
	/** Money picked up in Mann vs. Machine. */
	cash: PerkTenths,
	/** Progress of contracts. */
	contracts: PerkTenths,
	/** Credits earned by playing. */
	credits: PerkTenths,
	/** Chance of drops. */
	luck: PerkTenths,
	/** How often the pet brings a present. */
	present: PerkTenths,
	/** Slower wear of weapons. */
	wear: PerkTenths,
	/** XP. */
	xp: PerkTenths,
});

const PetSpeciesNumber = z.number().int().min(1);
const PetLevel = z.number().int().min(1).max(10);

/** The `pet` object of the Pet slot. */
export const PetSlotSchema = z.object({
	/** Today (UTC) is its birthday; the day it hatched is not one (#2017). */
	birthday: z.boolean(),
	/** Unix time it hatched (#2017). */
	born: z.number().int().min(0),
	/** Its tint, "RRGGBB"; empty: none. */
	colour: z.string(),
	/** The copy that is worn (`inventoryId`). */
	copy: ObjectIdString,
	/**
	 * Small particle system on it; empty: none. A pet has one effect (#1949): an
	 * Unusual pet has `unusual` of the slot and one with an Unusual title has
	 * `titleEffect`, and this is empty for both.
	 */
	effect: z.string(),
	gender: z.enum(PET_GENDER_KEYS),
	/**
	 * Unix time it is no longer a baby (#2017); 0: an adult. In the past for one
	 * that grew up. `size` is that of the adult: the game makes a baby smaller.
	 */
	grownAt: z.number().int().min(0),
	hunger: z.enum(PET_HUNGER_KEYS),
	level: PetLevel,
	/**
	 * The player skin it is shown as (#366), a number in `configs/pets.cfg`; left
	 * out: its own look. Never one its owner may not use now.
	 */
	look: PetSpeciesNumber.optional(),
	mood: z.enum(PET_MOOD_KEYS),
	/** The name its owner gave it; empty: none. */
	name: z.string(),
	perks: PetPerksSchema,
	/** Percent of the species' `modelscale`. */
	size: z.number().int().min(1).max(1000),
	/** Skin number of the model. */
	skin: z.number().int().min(0),
	/** Its number in `configs/pets.cfg`. */
	species: PetSpeciesNumber,
	/** What it fights other pets with (#3611); it does nothing to players. */
	stats: z.object({
		attack: z.number().int().min(1),
		defence: z.number().int().min(1),
		health: z.number().int().min(1),
	}),
	/** The words of the title over it (#1949); empty: none. */
	title: z.string(),
	/** Colour of the title, "RRGGBB"; empty: none. */
	titleColour: z.string(),
	/** Effect of an Unusual title, "<kind> <system>" as `unusual` of a slot; empty: none. */
	titleEffect: z.string(),
});
export type PetSlot = z.infer<typeof PetSlotSchema>;

/* --------------------------------- events ---------------------------------- */

export const itemsPetFeed = defineEvent({
	class: "value",
	description:
		"Feed one owned pet with one owned food, which is used up. The food fills it by its own value, half as much again when it is the favourite of the species, up to 100. A full pet is refused (`PET_FULL`) and the food is kept.",
	domain: "items",
	emitters: ["pets_tf2"],
	limits: { perPlayerPerMinute: 30 },
	payload: z
		.object({
			/** The pet (`inventoryId`). */
			copy: ObjectIdString,
			food: z.enum(PET_FOOD_ITEM_KEYS),
		})
		.strict(),
	result: z.object({
		/** The food was the favourite of the species. */
		favourite: z.boolean(),
		/** How full the pet is after the meal, 0 to 100. */
		food: z.number().int().min(0).max(100),
		hunger: z.enum(PET_HUNGER_KEYS),
		/** How many of this food the player still has. */
		left: z.number().int().min(0),
	}),
	type: "items.pet.feed",
});

export const itemsPetRename = defineEvent({
	class: "settings",
	description:
		"Name one owned pet, or take its name off with an empty one. At most 32 letters and 63 bytes; a name that does not fit is refused (`INVALID_NAME`), a word that is not allowed too (`NAME_NOT_ALLOWED`).",
	domain: "items",
	emitters: ["pets_tf2"],
	limits: { perPlayerPerMinute: 10 },
	payload: z
		.object({
			/** The pet (`inventoryId`). */
			copy: ObjectIdString,
			/** Longer than a name may be, so that a long one gets its own refusal. */
			name: z.string().max(200),
		})
		.strict(),
	result: z.object({
		/** The name as it is kept: trimmed, single spaces. */
		name: z.string(),
	}),
	type: "items.pet.rename",
});

/**
 * Notice sent when a player finds a pet egg by playing: `{ name, quality,
 * source }`, the source as in EGG_SOURCES of @hype/contracts/pets/egg-drops.
 */
export const ITEMS_EGG_FOUND_NOTICE = "items.eggFound";

export const itemsPetTitle = defineEvent({
	class: "settings",
	description:
		"Give one owned pet a title, or take it off with both fields empty: one of the player's pet titles, which leaves the pet it was on (`NOT_A_PET_TITLE` for another item), or a title the pet earned (`TITLE_NOT_EARNED`).",
	domain: "items",
	emitters: ["pets_tf2"],
	limits: { perPlayerPerMinute: 10 },
	payload: z
		.object({
			/** The pet (`inventoryId`). */
			copy: ObjectIdString,
			/** Key of a title this pet earned; empty: none. */
			earned: z.union([z.literal(""), z.enum(PET_EARNED_TITLE_ITEM_KEYS)]),
			/** The pet title (`inventoryId`); empty: none. Not together with `earned`. */
			title: z.union([z.literal(""), ObjectIdString]),
		})
		.strict(),
	result: z.object({
		/** The words over the pet now; empty: none. */
		text: z.string(),
	}),
	type: "items.pet.title",
});

/* ---------------------------------- read ----------------------------------- */

/** Most pets one answer lists. */
export const PETS_LIST_MAX = 100;

/** Most pet titles one answer lists; those on a pet come first. */
export const PET_TITLES_MAX = 50;

/** Answer of the read `pets` of a player: the pets, foods and pet titles they own. */
export const PlayerPetsResponse = z.object({
	/**
	 * Unix time the egg of two of their pets can hatch (#2017), on the website; 0:
	 * no such egg. In the past while a ready egg waits.
	 */
	eggReadyAt: z.number().int().min(0),
	/** Foods they have at least one of; wrapped presents are left out. */
	foods: z.array(
		z.object({
			count: z.number().int().min(1),
			key: z.enum(PET_FOOD_ITEM_KEYS),
			/** The name of the food, to show. */
			name: z.string(),
		})
	),
	/** The worn pet first, then the highest level; wrapped presents are left out. */
	pets: z
		.array(
			z.object({
				/** Its age in words, to show: "Hatched today", "12 days old", "2 years old" (#2017). */
				age: z.string(),
				/** Still a baby. */
				baby: z.boolean(),
				/** The copy (`inventoryId`). */
				copy: ObjectIdString,
				/** The titles it earned (#1949). */
				earned: z.array(
					z.object({
						key: z.enum(PET_EARNED_TITLE_ITEM_KEYS),
						text: z.string(),
					})
				),
				/** Worn in the active preset. */
				equipped: z.boolean(),
				gender: z.enum(PET_GENDER_KEYS),
				hunger: z.enum(PET_HUNGER_KEYS),
				level: PetLevel,
				/** Litters it had (#2017); a pet can have 5. */
				litters: z.number().int().min(0),
				/** The name its owner gave it; empty: none. */
				name: z.string(),
				rarity: z.enum(PET_RARITY_KEYS),
				/** Unix time it can breed again (#2017); 0 or in the past: it does not rest. */
				restsUntil: z.number().int().min(0),
				/** Its number in `configs/pets.cfg`. */
				species: PetSpeciesNumber,
				/** Key of the earned title it wears; empty: none. */
				title: z.string(),
				/** An Unusual pet: the website calls it "Unusual Crow" (#2124). */
				unusual: z.boolean(),
			})
		)
		.max(PETS_LIST_MAX),
	/** Their pet titles (#1949); wrapped presents are left out. */
	titles: z
		.array(
			z.object({
				/** The copy (`inventoryId`). */
				copy: ObjectIdString,
				/** The pet it is on (`inventoryId`); empty: none. */
				onPet: z.string(),
				/** Its words. */
				text: z.string(),
			})
		)
		.max(PET_TITLES_MAX),
});
export type PlayerPets = z.infer<typeof PlayerPetsResponse>;
