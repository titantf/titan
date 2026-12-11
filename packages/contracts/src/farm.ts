/**
 * Titan Farm: request and response schemas of `/api/farm`. The follows it
 * builds on are in ./follows. The crops, numbers and pure rules are zod free in
 * ./farm-catalog (client bundles import them from there).
 */
import { z } from "zod";

import { FARM_CROP_IDS, FARM_RULES } from "./farm-catalog";

export const farmCropIdSchema = z.enum(FARM_CROP_IDS);

/** 1, 10 or "all" (everything the crop still needs, as far as the drips go). */
export const farmWaterAmountSchema = z.union([
	z.literal(1),
	z.literal(10),
	z.literal("all"),
]);

export const farmPlantSchema = z.object({ cropId: farmCropIdSchema });
export const farmWaterSchema = z.object({ amount: farmWaterAmountSchema });
export const farmSeedBuySchema = z.object({
	cropId: farmCropIdSchema,
	quantity: z.number().int().min(1).max(FARM_RULES.seedBuyMax),
});
export const farmFriendWaterSchema = z.object({
	amount: z.number().int().min(1).max(FARM_RULES.friendWaterMax),
});

const isoDate = z.string();

export const farmCropStateSchema = z.object({
	id: farmCropIdSchema,
	name: z.string(),
	/** Water still needed to reach Harvest. */
	need: z.number().int(),
	plantedAt: isoDate,
	/** 0..1 share of the crop's water. */
	progress: z.number(),
	/** 0 Seedling, 1 Tree, 2 Fruit, 3 Harvest. */
	stage: z.number().int().min(0).max(3),
	stageName: z.string(),
	/** Water poured so far, and the total the crop needs. */
	water: z.number().int(),
	waterNeeded: z.number().int(),
});
export type FarmCropState = z.infer<typeof farmCropStateSchema>;

/**
 * The weekly credit cap the arcade games share (one cap, one counter per UTC
 * week): what may be paid, what was paid, and when the counter resets.
 */
export const arcadeWeekSchema = z.object({
	capCents: z.number().int(),
	paidCents: z.number().int(),
	resetsAt: isoDate,
});
export type ArcadeWeek = z.infer<typeof arcadeWeekSchema>;

export const farmStateSchema = z.object({
	bonusCap: z.number().int(),
	canHarvest: z.boolean(),
	checkIn: z.object({ done: z.boolean(), nextAt: isoDate }),
	crop: farmCropStateSchema.nullable(),
	dripCap: z.number().int(),
	drips: z.number().int(),
	finds: z.object({ perDay: z.number().int(), today: z.number().int() }),
	friends: z.object({ perDay: z.number().int(), today: z.number().int() }),
	/** Seconds until regen reaches the cap (0 when there). */
	fullInSeconds: z.number().int(),
	harvests: z.number().int(),
	/** Seconds to the next regen drip; null while at or above the cap. */
	nextDripInSeconds: z.number().int().nullable(),
	seeds: z.record(farmCropIdSchema, z.number().int()),
	serverTime: isoDate,
	week: arcadeWeekSchema,
});
export type FarmState = z.infer<typeof farmStateSchema>;

export const farmWaterResultSchema = z.object({
	poured: z.number().int(),
	state: farmStateSchema,
});
export type FarmWaterResult = z.infer<typeof farmWaterResultSchema>;

export const farmPlantResultSchema = z.object({ state: farmStateSchema });
export type FarmPlantResult = z.infer<typeof farmPlantResultSchema>;

export const farmHarvestSchema = z.object({
	cropId: farmCropIdSchema,
	/** Credits held back because the weekly cap was reached. */
	cappedCents: z.number().int(),
	creditsCents: z.number().int(),
	item: z.object({ id: z.string(), name: z.string() }).nullable(),
	seedBack: z.boolean(),
	xp: z.number().int(),
});
export type FarmHarvest = z.infer<typeof farmHarvestSchema>;

export const farmHarvestResultSchema = z.object({
	harvest: farmHarvestSchema,
	state: farmStateSchema,
});
export type FarmHarvestResult = z.infer<typeof farmHarvestResultSchema>;

export const farmSeedBuyResultSchema = z.object({
	balanceCents: z.number().int(),
	costCents: z.number().int(),
	cropId: farmCropIdSchema,
	quantity: z.number().int(),
	state: farmStateSchema,
});
export type FarmSeedBuyResult = z.infer<typeof farmSeedBuyResultSchema>;

export const farmCheckInResultSchema = z.object({
	drips: z.number().int(),
	seed: farmCropIdSchema,
	state: farmStateSchema,
});
export type FarmCheckInResult = z.infer<typeof farmCheckInResultSchema>;

export const farmFriendSchema = z.object({
	avatar: z.string(),
	crop: z
		.object({
			id: farmCropIdSchema,
			name: z.string(),
			progress: z.number(),
			stage: z.number().int(),
			stageName: z.string(),
		})
		.nullable(),
	/** When the follow both ways is old enough (null when it already is). */
	eligibleAt: isoDate.nullable(),
	name: z.string(),
	steamId: z.string(),
	wateredToday: z.boolean(),
});
export type FarmFriend = z.infer<typeof farmFriendSchema>;

export const farmFriendsSchema = z.object({
	items: z.array(farmFriendSchema),
	perDay: z.number().int(),
	today: z.number().int(),
});
export type FarmFriends = z.infer<typeof farmFriendsSchema>;

export const farmFriendWaterResultSchema = z.object({
	friend: farmFriendSchema,
	poured: z.number().int(),
	state: farmStateSchema,
	thanks: z.number().int(),
});
export type FarmFriendWaterResult = z.infer<typeof farmFriendWaterResultSchema>;
