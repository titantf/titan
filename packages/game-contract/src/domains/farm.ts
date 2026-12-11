// Domain contract: farm (Titan Farm, `!farm` in titan-farm).
//
// The plugin shows the player's farm and relays their choice; the website's
// server decides everything with the same rules as `/api/farm`:
// - `GET /players/:steamId64/farm` reads the farm (private: the player must be
//   on the calling server);
// - `farm.plant` plants a seed from the player's bag;
// - `farm.water` pours 1, 10 or all the drips the crop still needs;
// - `farm.harvest` collects a ripe crop (credits up to the weekly cap, XP,
//   maybe a seed back or an item). The crop leaves the plot in one
//   conditional update, so it pays once whichever side collects it.
// Found seeds from play time come from the `playtime` counter (players-chat
// `onPlaytime`); each find is announced with the `farm.seedFound` notice.
//
// Crop ids are validated by the server against the farm catalogue
// (`@hype/contracts/farm-catalog`): squash, cabbage, peppers, corn, wheat,
// pumpkin. After changing this file run `bun run game:gen-sp` and
// `bun run game:gen-docs`.
import { z } from "zod";

import { defineEvent } from "../registry";

/** Domain key. */
export const farmDomain = "farm" as const;

/** Crop id as sent by the plugin (checked against the catalogue by the server). */
export const FarmCropRef = z
	.string()
	.regex(/^[a-z]{2,16}$/u, "Invalid crop id");

/** The farm as the plugin shows it (flat: ripext reads it by key). */
export const FarmGameState = z.object({
	bonusCap: z.number().int(),
	canHarvest: z.boolean(),
	checkedInToday: z.boolean(),
	/** "" when the field is empty. */
	cropId: z.string(),
	cropName: z.string(),
	dripCap: z.number().int(),
	drips: z.number().int(),
	/** Seconds until regen fills the meter (0 when full). */
	fullIn: z.number().int(),
	hasCrop: z.boolean(),
	/** Seconds to the next drip (0 while regen is idle at or above the cap). */
	nextDripIn: z.number().int(),
	/** 0..100 share of the crop's water. */
	progressPct: z.number().int(),
	/** Every crop with the seeds held (0 for none), in catalogue order. */
	seeds: z.array(
		z.object({ count: z.number().int(), id: z.string(), name: z.string() })
	),
	/** 0 Seedling, 1 Tree, 2 Fruit, 3 Harvest. */
	stage: z.number().int(),
	stageName: z.string(),
	water: z.number().int(),
	waterNeeded: z.number().int(),
	weekCapCents: z.number().int(),
	weekPaidCents: z.number().int(),
});
export type FarmGameState = z.infer<typeof FarmGameState>;

const PLAYER_LIMITS = { perPlayerPerMinute: 30, perServerPerMinute: 600 };

export const FarmPlantPayload = z.object({ cropId: FarmCropRef });
export const FarmPlantResult = z.object({ state: FarmGameState });

export const farmPlant = defineEvent({
	class: "value",
	description:
		"Plant a seed from the player's bag in their empty field (same rules as POST /api/farm/plant). FIELD_IN_USE while a crop grows, NO_SEED without a seed of that crop, UNKNOWN_CROP for an id outside the catalogue.",
	domain: "farm",
	emitters: ["titan-farm"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: FarmPlantPayload,
	result: FarmPlantResult,
	type: "farm.plant",
});

export const FARM_WATER_MODES = ["one", "ten", "all"] as const;
export const FarmWaterPayload = z.object({ mode: z.enum(FARM_WATER_MODES) });
export const FarmWaterResult = z.object({
	poured: z.number().int(),
	state: FarmGameState,
});
export type FarmWaterResult = z.infer<typeof FarmWaterResult>;

export const farmWater = defineEvent({
	class: "value",
	description:
		"Water the player's crop with 1, 10 or all the drips it still needs, as far as the drip meter goes (same rules as POST /api/farm/water). Drips come from the server clock only. NO_CROP, CROP_RIPE, NO_DRIPS.",
	domain: "farm",
	emitters: ["titan-farm"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: FarmWaterPayload,
	result: FarmWaterResult,
	type: "farm.water",
});

export const FarmHarvestPayload = z.object({});
export const FarmHarvestResult = z.object({
	/** Credits held back by the weekly cap. */
	cappedCents: z.number().int(),
	creditsCents: z.number().int(),
	cropName: z.string(),
	/** "" when no item dropped. */
	itemName: z.string(),
	seedBack: z.boolean(),
	state: FarmGameState,
	xp: z.number().int(),
});
export type FarmHarvestResult = z.infer<typeof FarmHarvestResult>;

export const farmHarvest = defineEvent({
	class: "value",
	description:
		"Collect the player's ripe crop (same rules as POST /api/farm/harvest): credits up to the weekly farm cap (ledger reason farm.harvest), XP, a chance of a seed back and a small chance of an EXP pack or cosmetic. Pays once per crop. NO_CROP, NOT_RIPE.",
	domain: "farm",
	emitters: ["titan-farm"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: FarmHarvestPayload,
	result: FarmHarvestResult,
	type: "farm.harvest",
});

/** Notice sent when play time finds a seed: `{ cropId, cropName }`. */
export const FARM_SEED_FOUND_NOTICE = "farm.seedFound";
