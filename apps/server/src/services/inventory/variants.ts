// Rarity variants, TF2 style: one base item, one definition per rarity that
// points to it (`StoreItem.parentId`, unique per base and quality). The one
// module that finds the base of a variant and finds or creates a variant:
// Chemistry Set crafts and Titanium grants both go through it. It also owns
// the rule that keeps variants out of every drop pool and the shop.
import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import {
	CRAFTED_QUALITIES,
	isCraftedQuality,
	NEVER_DROPPED_QUALITIES,
} from "@hype/contracts/items";
import { StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import type { ClientSession, Id, StoreItemDoc } from "./items";

/** Fields a variant copies from its base (it differs in quality and price). */
export const VARIANT_COPY_FIELDS = [
	"description",
	"function",
	"image",
	"isGiftable",
	"isMarketable",
	"isTradable",
	"loadoutSlot",
	"maxLevel",
	"minLevel",
	"name",
	"type",
	"typeCustom",
] as const;

interface VariantLike {
	parentId?: unknown;
	quality?: string | null;
	/** Set when staff retired the definition (staff Items manager). */
	retiredAt?: Date | null;
	type?: string | null;
}

/** A crafted-rarity variant (Holy, Divine, Grand or Sacred with a base). */
export const isCraftedVariant = (def: VariantLike): boolean =>
	Boolean(def.parentId) && isCraftedQuality(def.quality);

/**
 * Definitions no drop pool, reward pool or shop may hold: staff and
 * crafted-only qualities, crafted variants (a Sacred variant included;
 * standalone Sacred items keep dropping), Chemistry Sets (they come only
 * from their own drop roll, the gem shop and staff grants) and items staff
 * retired (owned copies keep working; nothing new is handed out).
 */
export const isNeverDropped = (def: VariantLike): boolean =>
	(NEVER_DROPPED_QUALITIES as readonly string[]).includes(def.quality ?? "") ||
	isCraftedVariant(def) ||
	def.type === CHEMISTRY_SET_TYPE ||
	Boolean(def.retiredAt);

/** Mongo clause matching what `isNeverDropped` matches. */
export const neverDroppedClauses = (): Record<string, unknown>[] => [
	{ quality: { $in: [...NEVER_DROPPED_QUALITIES] } },
	{
		parentId: { $type: "objectId" },
		quality: { $in: [...CRAFTED_QUALITIES] },
	},
	{ type: CHEMISTRY_SET_TYPE },
	{ retiredAt: { $type: "date" } },
];

/** Filter to AND into a drop pool: excludes everything `isNeverDropped` matches. */
export const droppableFilter = (): Record<string, unknown> => ({
	$nor: neverDroppedClauses(),
});

/** The base item id of a definition (its parent, or itself). */
export const baseIdOf = (def: { _id: unknown; parentId?: unknown }): unknown =>
	def.parentId ?? def._id;

/** The base definition of `def` (itself when it has no parent). */
export function loadBase(
	def: StoreItemDoc,
	session?: ClientSession
): Promise<StoreItemDoc | null> {
	if (!def.parentId) {
		return Promise.resolve(def);
	}
	return StoreItemModel.findById(def.parentId, null, {
		session,
	}).lean<StoreItemDoc>();
}

/** The `quality` variant of a base item, or null. */
export function findVariant(
	baseId: Id,
	quality: string,
	session?: ClientSession
): Promise<StoreItemDoc | null> {
	return StoreItemModel.findOne({ parentId: baseId, quality }, null, {
		session,
	}).lean<StoreItemDoc>();
}

/**
 * A lost race (a definition another transaction just created, a row it just
 * changed): retried by `withTransaction` as a transient transaction error,
 * and the retry sees the winner's write.
 */
export class DefinitionRaceError extends Error {
	readonly errorLabels = ["TransientTransactionError"];
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "DefinitionRaceError";
	}
}

/**
 * Serialize "find or create" on one definition: write to it first, so two
 * transactions that both miss the definition they are about to create
 * conflict here and one of them retries (and then finds it).
 */
export async function claimDefinition(id: Id, session: ClientSession) {
	await StoreItemModel.updateOne(
		{ _id: id },
		{ $currentDate: { updatedAt: true } },
		{ session, timestamps: false }
	);
}

export interface VariantOptions {
	/**
	 * Titanium variants made before `parentId` existed share their base's
	 * name and have no parent: link such a definition instead of making a
	 * second one.
	 */
	adoptUnlinkedByName?: boolean;
}

/**
 * The `quality` variant of `base`, created (price 0, never in the shop) when
 * it does not exist yet. Runs inside the caller's transaction; concurrent
 * calls make one definition (claim on the base, unique index as a backstop).
 */
export async function findOrCreateVariant(
	base: StoreItemDoc,
	quality: string,
	session: ClientSession,
	{ adoptUnlinkedByName = false }: VariantOptions = {}
): Promise<{ created: boolean; variant: StoreItemDoc }> {
	if (base.parentId) {
		throw new Error("findOrCreateVariant needs a base item, not a variant");
	}
	const existing = await findVariant(base._id, quality, session);
	if (existing) {
		return { created: false, variant: existing };
	}
	await claimDefinition(base._id, session);
	if (adoptUnlinkedByName) {
		const unlinked = await StoreItemModel.findOneAndUpdate(
			{ _id: { $ne: base._id }, name: base.name, parentId: null, quality },
			{ $set: { parentId: base._id } },
			{ returnDocument: "after", session }
		).lean<StoreItemDoc>();
		if (unlinked) {
			return { created: false, variant: unlinked };
		}
	}
	const copy: Record<string, unknown> = {
		parentId: base._id,
		price: 0,
		quality,
		sale: 0,
	};
	for (const field of VARIANT_COPY_FIELDS) {
		copy[field] = base[field];
	}
	try {
		const [doc] = await StoreItemModel.create([copy], { session });
		return { created: true, variant: doc?.toObject() as StoreItemDoc };
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw new DefinitionRaceError("Concurrent variant create; retrying", {
				cause: error,
			});
		}
		throw error;
	}
}
