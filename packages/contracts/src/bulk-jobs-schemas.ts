/**
 * Response schemas of the bulk jobs (#1721, zod). The plain types live in
 * `./bulk-jobs` so client code can import them without pulling zod in; the
 * server documents its routes with these, and a type test below keeps the two
 * in step.
 */
import { z } from "zod";

import { arcadePlayRewardSchema } from "./arcade-play";
import {
	BULK_KINDS,
	BULK_STATUSES,
	type BulkDetail,
	type BulkDrop,
	type BulkJob,
	type BulkJobList,
	type BulkJobStart,
	type BulkJobView,
	type ChestJobStart,
	type EggsJobStart,
} from "./bulk-jobs";
import { lotteryBatchResultSchema, safeBatchResultSchema } from "./casino";
import { autoSlotSkippedSchema } from "./collection-auto-slot-schemas";
import { HubRewardSchema } from "./contracts-hub";
import type { ChestResult } from "./inventory";
import { itemCopyDefSchema, itemDefSchema } from "./inventory-schemas";
import { paintSchema } from "./item-copy";
import type { PageResult } from "./pagination";
import { hatchPetResponseSchema } from "./pets/api-schemas";
import { petCopySchema } from "./pets/copy-schema";

const unusualEffectSchema = z.object({ id: z.number(), name: z.string() });

export const bulkDropSchema = z.object({
	bonus: z.boolean(),
	copyId: z.string().optional(),
	count: z.number().int(),
	eggImage: z.string().optional(),
	item: itemDefSchema,
	key: z.string(),
	level: z.number().nullable(),
	paint: paintSchema.optional(),
	pet: petCopySchema.optional(),
	shiny: z.boolean().optional(),
	unusual: unusualEffectSchema.nullable(),
});

export const bulkJobSchema = z.object({
	auto: z
		.boolean()
		.describe("Started by the player's own setting, not by a press"),
	best: bulkDropSchema.nullable(),
	createdAt: z.string(),
	done: z.number().int(),
	failed: z.array(
		z.object({
			code: z.string(),
			count: z.number().int(),
			message: z.string(),
		})
	),
	finishedAt: z.string().nullable(),
	id: z.string(),
	kind: z.enum(BULK_KINDS),
	label: z.string().nullable(),
	play: arcadePlayRewardSchema.nullable(),
	reel: z.boolean(),
	retrying: z.boolean(),
	seen: z.boolean(),
	status: z.enum(BULK_STATUSES),
	stopping: z.boolean(),
	total: z.number().int(),
});

/** `GET /api/bulk-jobs`. */
export const bulkJobListSchema = z.object({ jobs: z.array(bulkJobSchema) });

export const bulkDetailSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("cards"),
		used: z.array(
			z.object({ item: itemCopyDefSchema, quantity: z.number().int() })
		),
	}),
	z.object({
		kind: z.literal("collection"),
		skipped: z.array(autoSlotSkippedSchema),
		xp: z.number().int(),
	}),
	z.object({
		kind: z.literal("contracts"),
		rewards: z.array(HubRewardSchema),
		unpaid: z.array(z.string()).optional(),
	}),
	z.object({ kind: z.literal("lottery"), result: lotteryBatchResultSchema }),
	z.object({ kind: z.literal("safe"), result: safeBatchResultSchema }),
]);

/** `GET /api/bulk-jobs/:id`. */
export const bulkJobViewSchema = z.object({
	detail: bulkDetailSchema.nullable(),
	job: bulkJobSchema,
});

/** `GET /api/bulk-jobs/:id/drops`. */
export const bulkDropsPageSchema = z.object({
	items: z.array(bulkDropSchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});

/** The start routes of cards and contracts. */
export const bulkJobStartSchema = z.object({
	job: bulkJobSchema,
	started: z.boolean(),
});

const openedItemSchema = z.object({
	chemistrySet: itemDefSchema.nullable().optional(),
	chestId: z.string(),
	goldenKey: z.object({ other: itemDefSchema }).nullable().optional(),
	inventoryId: z.string(),
	item: itemCopyDefSchema,
	level: z.number().nullable().optional(),
	unusual: unusualEffectSchema.nullable().optional(),
	upgraded: z.boolean(),
});
/** With the second item of a Time Capsule (#935). */
const chestResultSchema = openedItemSchema.extend({
	bonus: openedItemSchema.nullable().optional(),
});

/** `POST /api/inventory/chests/jobs`. */
export const chestJobStartSchema = bulkJobStartSchema.extend({
	results: z.array(chestResultSchema).nullable(),
});

/** `POST /api/pets/hatch/jobs`. */
export const eggsJobStartSchema = bulkJobStartSchema.extend({
	results: z.array(hatchPetResponseSchema).nullable(),
});

// Compile-time check: the schemas describe exactly the exported types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const BULK_JOB_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof bulkDropSchema>, BulkDrop>,
	Same<z.infer<typeof bulkJobSchema>, BulkJob>,
	Same<z.infer<typeof bulkJobListSchema>, BulkJobList>,
	Same<z.infer<typeof bulkDetailSchema>, BulkDetail>,
	Same<z.infer<typeof bulkJobViewSchema>, BulkJobView>,
	Same<z.infer<typeof bulkDropsPageSchema>, PageResult<BulkDrop>>,
	Same<z.infer<typeof bulkJobStartSchema>, BulkJobStart>,
	Same<z.infer<typeof chestResultSchema>, ChestResult>,
	Same<z.infer<typeof chestJobStartSchema>, ChestJobStart>,
	Same<z.infer<typeof eggsJobStartSchema>, EggsJobStart>,
] = [true, true, true, true, true, true, true, true, true, true];
