/**
 * Chemistry Sets: request and response schemas of `/api/chemistry`. The rule
 * table (copies, odds, prices) is zod free in ./chemistry-rules, which client
 * bundles import directly.
 */
import { z } from "zod";

import { CHEMISTRY_RARITIES, CHEMISTRY_RULES } from "./chemistry-rules";
import type { ItemDef } from "./inventory";

export {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
	type ChemistryRarity,
	type ChemistryRules,
	chemistrySetName,
	oneIn,
	percentOf,
} from "./chemistry-rules";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;
const idSchema = z.string().regex(OBJECT_ID_RE, "Invalid id");

export const chemistryRaritySchema = z.enum(CHEMISTRY_RARITIES);

/** An item definition as the inventory serializes it (ItemDef). */
export const chemistryItemSchema = z.object({
	description: z.string(),
	function: z.string(),
	image: z.string(),
	itemId: z.string(),
	legacyId: z.number().int().nullable(),
	levelRange: z
		.object({ max: z.number().int(), min: z.number().int() })
		.nullable()
		.optional(),
	limited: z.boolean(),
	name: z.string(),
	parentId: z.string().nullable().optional(),
	price: z.number(),
	quality: z.string(),
	sale: z.number(),
	type: z.string(),
	typeExplanation: z.string().nullable().optional(),
}) satisfies z.ZodType<ItemDef>;

/** Why an unopened set cannot be started right now (null: it can). */
export const chemistryBlockSchema = z
	.enum(["ALREADY_ACTIVE", "TOO_MANY_ACTIVE"])
	.nullable();

/** An unopened set in your inventory. */
export const chemistrySetSchema = z.object({
	blocked: chemistryBlockSchema,
	copiesNeeded: z.number().int(),
	inventoryId: z.string(),
	rarity: chemistryRaritySchema,
	set: chemistryItemSchema,
	target: chemistryItemSchema,
});
export type ChemistrySetView = z.infer<typeof chemistrySetSchema>;

/** A set on the bench (started, filling). */
export const chemistryProgressSchema = z.object({
	added: z.number().int(),
	/** Plain copies of the target you own (what "Add all" takes). */
	eligible: z.number().int(),
	id: z.string(),
	needed: z.number().int(),
	/** Favourited copies and the copy kept for an equipped slot. */
	protectedCopies: z.number().int(),
	rarity: chemistryRaritySchema,
	set: chemistryItemSchema,
	startedAt: z.string(),
	target: chemistryItemSchema,
});
export type ChemistryProgressView = z.infer<typeof chemistryProgressSchema>;

/** A completed craft (the shelf). */
export const chemistryCraftSchema = z.object({
	completedAt: z.string(),
	id: z.string(),
	/** The crafted copy (the target in the set's rarity). */
	item: chemistryItemSchema,
	rarity: chemistryRaritySchema,
	target: chemistryItemSchema,
});
export type ChemistryCraftView = z.infer<typeof chemistryCraftSchema>;

/** GET /api/chemistry: the bench, unopened sets and the shelf. */
export const chemistryOverviewSchema = z.object({
	active: z.array(chemistryProgressSchema),
	completed: z.array(chemistryCraftSchema),
	unopened: z.array(chemistrySetSchema),
});
export type ChemistryOverview = z.infer<typeof chemistryOverviewSchema>;

/** POST /api/chemistry/sets: open an unopened set onto the bench. */
export const chemistryStartSchema = z.object({ inventoryId: idSchema });

/** POST /api/chemistry/sets/:id/copies: pour copies of the target in. */
export const chemistryAddSchema = z.object({
	count: z.number().int().min(1).max(CHEMISTRY_RULES.maxAddPerRequest),
	/** Also take favourited copies and the copy kept for an equipped slot. */
	includeProtected: z.boolean().default(false),
});
export type ChemistryAddInput = z.input<typeof chemistryAddSchema>;

export const chemistryAddResultSchema = z.object({
	added: z.number().int(),
	progress: chemistryProgressSchema,
});
export type ChemistryAddResult = z.infer<typeof chemistryAddResultSchema>;

export const chemistryCompleteResultSchema = z.object({
	craft: chemistryCraftSchema,
	inventoryId: z.string(),
});
export type ChemistryCompleteResult = z.infer<
	typeof chemistryCompleteResultSchema
>;

export const chemistryAbandonResultSchema = z.object({
	abandoned: z.literal(true),
	id: z.string(),
});

/** An item a set can target, with how many plain copies you own. */
export const chemistryTargetSchema = z.object({
	item: chemistryItemSchema,
	owned: z.number().int(),
});
export type ChemistryTarget = z.infer<typeof chemistryTargetSchema>;

export const chemistryTargetsQuerySchema = z.object({
	q: z.string().trim().min(2).max(64),
});
export const chemistryTargetsSchema = z.object({
	items: z.array(chemistryTargetSchema),
});

/** POST /api/chemistry/purchases: buy the shop set for a target, in gems. */
export const chemistryPurchaseSchema = z.object({ targetItemId: idSchema });
export const chemistryPurchaseResultSchema = z.object({
	gems: z.number().int(),
	set: chemistrySetSchema,
});
export type ChemistryPurchaseResult = z.infer<
	typeof chemistryPurchaseResultSchema
>;

/* ---------------------------------- staff --------------------------------- */

export const CHEMISTRY_STATUSES = ["active", "completed", "abandoned"] as const;
export type ChemistryStatus = (typeof CHEMISTRY_STATUSES)[number];

export const chemistryAdminQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(100).default(50),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	status: z.enum([...CHEMISTRY_STATUSES, "all"]).default("all"),
});

export const chemistryAdminRowSchema = z.object({
	added: z.number().int(),
	endedAt: z.string().nullable(),
	id: z.string(),
	needed: z.number().int(),
	player: z.object({ name: z.string(), steamId: z.string() }),
	rarity: chemistryRaritySchema,
	startedAt: z.string(),
	status: z.enum(CHEMISTRY_STATUSES),
	target: chemistryItemSchema,
});
export type ChemistryAdminRow = z.infer<typeof chemistryAdminRowSchema>;

export const chemistryAdminPageSchema = z.object({
	items: z.array(chemistryAdminRowSchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});

/** POST /api/chemistry/admin/grants (root): give a player an unopened set. */
export const chemistryGrantSchema = z.object({
	rarity: chemistryRaritySchema,
	reason: z.string().trim().min(3).max(500),
	steamId: z.string().trim().min(1).max(64),
	targetItemId: idSchema,
});
export type ChemistryGrantInput = z.input<typeof chemistryGrantSchema>;

export const chemistryGrantResultSchema = z.object({
	inventoryId: z.string(),
	recipient: z.object({ name: z.string(), steamId: z.string() }),
	set: chemistryItemSchema,
});
export type ChemistryGrantResult = z.infer<typeof chemistryGrantResultSchema>;
