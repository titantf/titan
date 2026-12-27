// Rarity variants, TF2 style: one base item, one definition per rarity that
// points to it (`StoreItem.parentId`, unique per base and quality). The one
// module that finds the base of a variant and finds or creates a variant:
// Chemistry Set crafts and Titanium grants both go through it. It also owns
// the rule that keeps variants out of every drop pool and the shop.
import { ART_ITEM_TYPES } from "@hype/contracts/art-pieces";
import { BLUEPRINT_ITEM_TYPE } from "@hype/contracts/blueprint-items";
import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import { HUNT_CARD_TYPE } from "@hype/contracts/hunt";
import {
	CRAFTED_QUALITIES,
	isCraftedQuality,
	NEVER_DROPPED_QUALITIES,
} from "@hype/contracts/items";
import { PET_ITEM_TYPES } from "@hype/contracts/pets";
import { OTHER_SHOP_CURRENCIES } from "@hype/contracts/shop-currency";
import { StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { assertVariantAllowed } from "./collectables";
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
	/** The other currency the shop sells it for (#233), with its price. */
	currency?: string | null;
	currencyPrice?: number | null;
	/** Made by enchanting (#298). */
	enchanted?: boolean | null;
	parentId?: unknown;
	/** Titan+ only, dated and limited shop items (commerce/sale-rules.ts). */
	plusOnly?: boolean | null;
	quality?: string | null;
	/** Set when staff retired the definition (staff Items manager). */
	retiredAt?: Date | null;
	saleEndsAt?: number | null;
	saleStartsAt?: number | null;
	shopLimit?: number | null;
	type?: string | null;
}

/** A crafted-rarity variant (Holy, Divine, Grand or Sacred with a base). */
export const isCraftedVariant = (def: VariantLike): boolean =>
	Boolean(def.parentId) && isCraftedQuality(def.quality);

/** Sold for gems (#233), whatever its type. */
export const isPricedInGems = (
	def: Pick<VariantLike, "currency" | "currencyPrice">
): boolean =>
	(def.currencyPrice ?? 0) > 0 &&
	(OTHER_SHOP_CURRENCIES as readonly string[]).includes(def.currency ?? "");

/**
 * Definitions no drop pool or reward pool may hold: staff,
 * Iconic and crafted-only qualities, crafted variants (a Sacred variant included;
 * standalone Sacred items keep dropping), Chemistry Sets (they come only
 * from their own drop roll, the gem shop and staff grants), blueprints (a drop
 * roll of their own too, #1895), art pieces and finished artworks (#301), the cards of The Hunt (#387), pets, their eggs
 * and their food (#1608), items staff retired (owned copies keep working;
 * nothing new is handed out), variants enchanting made (#298) and items the shop sells to Titan+ players only,
 * between two dates or in a limited number (#1811, #312: a chest would hand
 * out more), and items sold for gems (#233).
 */
export const isNeverDropped = (def: VariantLike): boolean =>
	(NEVER_DROPPED_QUALITIES as readonly string[]).includes(def.quality ?? "") ||
	isCraftedVariant(def) ||
	(ART_ITEM_TYPES as readonly string[]).includes(def.type ?? "") ||
	def.type === BLUEPRINT_ITEM_TYPE ||
	def.type === CHEMISTRY_SET_TYPE ||
	def.type === HUNT_CARD_TYPE ||
	(PET_ITEM_TYPES as readonly string[]).includes(def.type ?? "") ||
	Boolean(def.retiredAt) ||
	Boolean(def.enchanted) ||
	Boolean(def.plusOnly) ||
	(def.saleEndsAt ?? 0) > 0 ||
	(def.saleStartsAt ?? 0) > 0 ||
	(def.shopLimit ?? 0) > 0 ||
	isPricedInGems(def);

/** Mongo clause matching what `isNeverDropped` matches. */
export const neverDroppedClauses = (): Record<string, unknown>[] => [
	{ quality: { $in: [...NEVER_DROPPED_QUALITIES] } },
	{
		parentId: { $type: "objectId" },
		quality: { $in: [...CRAFTED_QUALITIES] },
	},
	{ type: { $in: [...ART_ITEM_TYPES] } },
	{ type: BLUEPRINT_ITEM_TYPE },
	{ type: CHEMISTRY_SET_TYPE },
	{ type: HUNT_CARD_TYPE },
	{ type: { $in: [...PET_ITEM_TYPES] } },
	{ retiredAt: { $type: "date" } },
	{ enchanted: true },
	{ plusOnly: true },
	{ saleEndsAt: { $gt: 0 } },
	{ saleStartsAt: { $gt: 0 } },
	{ shopLimit: { $gt: 0 } },
	{
		currency: { $in: [...OTHER_SHOP_CURRENCIES] },
		currencyPrice: { $gt: 0 },
	},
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
	/** A new definition is made by enchanting (#298). */
	enchanted?: boolean;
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
	{ adoptUnlinkedByName = false, enchanted = false }: VariantOptions = {}
): Promise<{ created: boolean; variant: StoreItemDoc }> {
	if (base.parentId) {
		throw new Error("findOrCreateVariant needs a base item, not a variant");
	}
	// Never a collectable tier of an item meant to be used (#821).
	assertVariantAllowed(base, quality, "variant");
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
		...(enchanted ? { enchanted } : {}),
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
