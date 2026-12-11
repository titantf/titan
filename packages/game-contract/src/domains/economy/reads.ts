// Economy domain: the read endpoints (economy summary, net worth, oddity
// spawns) and the supply faucet tiers and roll. Re-exported by
// domains/economy.ts.
import { z } from "zod";
import { ObjectIdString } from "../../common";

export const EconomySummarySchema = z.object({
	computedAt: z.number().int(),
	/** Sum of credits of every profile (cents). */
	currencyCents: z.number().int(),
	/** Whole dollars of the cents fields (SourcePawn ints are 32-bit). */
	currencyDollars: z.number().int(),
	/** Sum of the store price of every inventory unit (cents). */
	itemsCents: z.number().int(),
	itemsDollars: z.number().int(),
	totalCents: z.number().int(),
	totalDollars: z.number().int(),
});
export type EconomySummary = z.infer<typeof EconomySummarySchema>;

export const NetWorthSchema = z.object({
	computedAt: z.number().int(),
	creditsCents: z.number().int(),
	itemsCents: z.number().int(),
	steamId: z.string(),
	totalCents: z.number().int(),
	/** Whole dollars of `totalCents` (SourcePawn ints are 32-bit). */
	totalDollars: z.number().int(),
});
export type NetWorth = z.infer<typeof NetWorthSchema>;

export const OdditySpawnSchema = z.object({
	model: z.string(),
	x: z.number(),
	y: z.number(),
	z: z.number(),
});

export const OdditiesResponseSchema = z.object({
	items: z.array(OdditySpawnSchema),
	map: z.string(),
});
export type OdditiesResponse = z.infer<typeof OdditiesResponseSchema>;

/** Faucet tiers (legacy `titan/loot/supply/variable.sp`). */
export const FAUCET_TIERS = [
	{ lootSeconds: 7.5, name: "Small", weight: 60, xp: 5000 },
	{ lootSeconds: 9, name: "Medium", weight: 21, xp: 7500 },
	{ lootSeconds: 11, name: "Large", weight: 10, xp: 15_000 },
	{ lootSeconds: 13, name: "Giant", weight: 5, xp: 30_000 },
	{ lootSeconds: 15, name: "Mega", weight: 3, xp: 50_000 },
	{ lootSeconds: 20, name: "Colossal", weight: 0.6, xp: 70_000 },
	{ lootSeconds: 25, name: "Colossal", weight: 0.3, xp: 90_000 },
	{ lootSeconds: 30, name: "Colossal", weight: 0.1, xp: 120_000 },
] as const;

/** Tiers ≥ this are "special": the looter gets 2× and team mates 1×. */
export const FAUCET_SPECIAL_TIER = 5;

export const FaucetRollQuery = z.object({
	/** Forced tier (admin spawn command); honoured on `dev` servers only. */
	tier: z.coerce
		.number()
		.int()
		.min(0)
		.max(FAUCET_TIERS.length - 1)
		.optional(),
});

export const FaucetRollSchema = z.object({
	expiresAt: z.number().int(),
	lootSeconds: z.number(),
	name: z.string(),
	rollId: ObjectIdString,
	special: z.boolean(),
	tier: z.number().int(),
	xp: z.number().int(),
});
export type FaucetRoll = z.infer<typeof FaucetRollSchema>;
