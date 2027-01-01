// What may go into a gift, and what an item is worth for the minimum.
//
// Ownership is the rule trade offers use (services/market/trades.ts), and an
// item whose "giftable" switch is off cannot go (#530, market/tradable.ts).
// On top of that a gift refuses favourites (like listings and the shop
// buy-back), refund tickets and any item whose shop value is not above the
// event's minimum. Everything the Gift Shop sells (gift cards, Titan+ passes,
// EXP packs) can go into a Secret Santa gift, including copies the player
// got as a gift themselves (#1350).
//
// The gift picker lists the WHOLE inventory (#937): a copy that cannot go
// is listed with its reason and shows greyed out, never silently missing.
// Copies the player owns but that sit elsewhere right now (listed on the
// market, staked in a coinflip, held by a giveaway or the lottery) are
// listed too, greyed out with where they are.
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { isCraftedQuality } from "@hype/contracts/items";
import type {
	SantaGiftableItem,
	SantaGiftableList,
} from "@hype/contracts/secret-santa";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	StoreItemModel,
} from "@hype/db";

import { SELL_GEM_CREDIT_CENTS } from "../commerce/constants";
import { cleanItemName } from "../commerce/items";
import { MARK_FIELDS, type MarkRead } from "../inventory/copy-marks";
import {
	copyViews,
	listedCopy,
	type StoredCopy,
	withCopy,
} from "../inventory/item-copies";
import { hidesItem } from "../inventory/present-view";
import { dollars } from "../market/common";
import { copyHold, loadOwnerHold } from "../market/item-hold";
import {
	creditValueOf,
	gemPriceValue,
	SHOP_PRICE_FIELDS,
	type ShopPriced,
	shopPricedFilter,
} from "../market/shop-value";
import { type MoveFlags, moveBlockReason } from "../market/tradable";

import type { Id, ObjectId, ParcelItemDoc, Session } from "./common";

export interface GiftDef extends Pick<MoveFlags, "isGiftable">, ShopPriced {
	_id: ObjectId;
	function?: string | null;
	image?: string | null;
	name: string;
	/** Base item when this is a rarity variant (Chemistry craft, Titanium). */
	parentId?: ObjectId | null;
	quality?: string | null;
	type?: string | null;
}

const DEF_FIELDS = {
	function: 1,
	image: 1,
	isGiftable: 1,
	name: 1,
	parentId: 1,
	...SHOP_PRICE_FIELDS,
	quality: 1,
	type: 1,
} as const;

const REFUND_TICKET_RE = /refund/i;
/** `price` itself is in gems (commerce/items.ts): Titan+ passes, EXP packs, cheat codes. */
const GEM_PRICED_RE = /plus|exppack|^Item_CheatCode_/i;

/** Refund tickets (`Item_Refund`, staff compensation): never giftable. */
export const isRefundTicket = (def: Pick<GiftDef, "function">): boolean =>
	REFUND_TICKET_RE.test(def.function ?? "");

const opts = (session?: Session | null) => (session ? { session } : {});

/** Cheapest shop price of each name among non-Titanium items. */
async function pricesByName(
	names: string[],
	session?: Session | null
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	if (names.length === 0) {
		return out;
	}
	const bases = await StoreItemModel.find(
		{
			...shopPricedFilter,
			name: { $in: [...new Set(names)] },
			quality: { $ne: "Titanium" },
		},
		{ name: 1, ...SHOP_PRICE_FIELDS },
		opts(session)
	).lean<(ShopPriced & { name: string })[]>();
	for (const base of bases) {
		const value = creditValueOf(base);
		const known = out.get(base.name);
		if (known === undefined || value < known) {
			out.set(base.name, value);
		}
	}
	return out;
}

/** Shop price of each base item a `parentId` points at. */
async function pricesById(
	ids: ObjectId[],
	session?: Session | null
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	if (ids.length === 0) {
		return out;
	}
	const bases = await StoreItemModel.find(
		{ _id: { $in: ids } },
		SHOP_PRICE_FIELDS,
		opts(session)
	).lean<(ShopPriced & { _id: ObjectId })[]>();
	for (const base of bases) {
		out.set(String(base._id), creditValueOf(base));
	}
	return out;
}

/**
 * Shop value per definition, in cents: the list price (a sale does not make
 * an item worth less as a gift), a price in gems at the site's gem rate. Rarity variants are created with price 0;
 * like the market's listing cap (market/price-cap.ts `referencePrice`) they
 * take their base item's price (`parentId`; unlinked legacy Titanium the
 * cheapest shop price of the same name), and unopened Chemistry Sets the
 * rule table's reference price. 0 when none of these applies.
 */
export async function giftValues(
	defs: GiftDef[],
	session?: Session | null
): Promise<Map<string, number>> {
	const unpriced = defs.filter((d) => creditValueOf(d) <= 0);
	const [byId, byName] = await Promise.all([
		pricesById(
			unpriced.flatMap((d) => (d.parentId ? [d.parentId] : [])),
			session
		),
		pricesByName(
			unpriced
				.filter((d) => !d.parentId && d.quality === "Titanium")
				.map((d) => d.name),
			session
		),
	]);
	const values = new Map<string, number>();
	for (const def of defs) {
		values.set(String(def._id), defValue(def, byId, byName));
	}
	return values;
}

function defValue(
	def: GiftDef,
	byId: Map<string, number>,
	byName: Map<string, number>
): number {
	const own = creditValueOf(def);
	if (own > 0) {
		// Gem prices count at the gem sell rate, like the Sell Gems page.
		return gemPriceValue(def) === null && GEM_PRICED_RE.test(def.function ?? "")
			? own * SELL_GEM_CREDIT_CENTS
			: own;
	}
	if (def.type === CHEMISTRY_SET_TYPE) {
		return isCraftedQuality(def.quality)
			? CHEMISTRY_RULES.marketReferenceCents[def.quality]
			: 0;
	}
	if (def.parentId) {
		return byId.get(String(def.parentId)) ?? 0;
	}
	return def.quality === "Titanium" ? (byName.get(def.name) ?? 0) : 0;
}

export const loadGiftDefs = (
	ids: Id[],
	session?: Session | null
): Promise<GiftDef[]> =>
	StoreItemModel.find({ _id: { $in: ids } }, DEF_FIELDS, opts(session)).lean<
		GiftDef[]
	>();

/**
 * One copy as the picker and the parcel show it, with its view as the reader
 * sees it (../inventory/item-copies.ts): a Gift Wrap present (#1351) shows as
 * the present to anyone but the player who wrapped it, with no value: that
 * would tell what is inside (#5330).
 */
export const toParcelItem = (
	item: Pick<ParcelItemDoc, "inventoryItemId" | "itemId" | "valueCents">,
	def: GiftDef | undefined,
	copy: ItemCopyView | undefined
): SantaGiftableItem =>
	withCopy(
		{
			id: String(item.inventoryItemId),
			image: def?.image ?? "",
			itemId: String(item.itemId),
			name: def ? cleanItemName(def.name) : "Unknown item",
			quality: def?.quality ?? "Common",
			type: def?.type ?? "Miscellaneous",
			valueCents: hidesItem(copy?.wrap) ? 0 : (item.valueCents ?? 0),
		},
		copy
	);

/**
 * Why one copy cannot go into a gift, or null when it can. The same checks
 * as wrapping (parcels.ts `takeItems`), in words for the picker.
 */
export function giftRefusal(
	def: GiftDef | undefined,
	copy: { favourite?: boolean | null; hidden?: boolean },
	valueCents: number,
	minCents: number
): string | null {
	if (!def) {
		return "This item is no longer in the catalogue.";
	}
	if (isRefundTicket(def)) {
		return "Refund tickets cannot be given.";
	}
	const blocked = moveBlockReason(def, "gift");
	if (blocked) {
		return blocked;
	}
	if (copy.favourite) {
		return "Favourited. Unfavourite it in your inventory to give it.";
	}
	if (valueCents <= minCents) {
		if (copy.hidden) {
			return "What is inside is not worth enough for this gift.";
		}
		return valueCents > 0
			? `Worth ${dollars(valueCents)}. Each item must be worth more than ${dollars(minCents)}.`
			: `Has no shop value. Each item must be worth more than ${dollars(minCents)}.`;
	}
	return null;
}

interface CopyRow extends MarkRead {
	_id: ObjectId;
	favourite?: boolean | null;
	heldUntil?: Date | null;
	itemId: ObjectId;
}

interface HeldRow {
	_id: ObjectId;
	at?: Date | null;
	/** The copy itself, as its holder keeps it. */
	copy: StoredCopy;
	itemId: ObjectId;
	reason: string;
}

/** Where a held copy is, by its holder's type (BankItem `lockRef.refType`). */
const HELD_REASONS: Record<string, string> = {
	Challenge: "A reward of your event campaign.",
	ChallengeSet: "A reward of your event campaign.",
	Coinflip: "Staked in a coinflip. It comes back when the flip ends.",
	CollectionSlot: "In your collection book. Take it out to give it.",
	// Also one from a prize pool, which an Officer started (#6339).
	Giveaway: "A prize in a running giveaway.",
	GuildPool: "In the prize pool of a guild. It cannot be taken out.",
	Jackpot: "In a jackpot round.",
	Lottery: "In the lottery.",
	Mysterybox: "In a bundle.",
	PlayerContract: "A reward of a contract you posted.",
	TradeOffer: "In a pending trade offer.",
};

export const LISTED_REASON =
	"Listed on the market. Remove the listing to give it.";

export const heldReason = (refType?: string | null): string =>
	HELD_REASONS[refType ?? ""] ?? "Held by a game or an offer right now.";

/**
 * Copies the player owns that are not in the inventory right now: active
 * market listings and copies a game, a giveaway or the lottery holds.
 */
async function heldCopies(userId: Id): Promise<HeldRow[]> {
	const [listings, held] = await Promise.all([
		MarketListingModel.find(
			{ sellerId: userId, status: "active" },
			{ createdAt: 1, itemId: 1, snapshot: 1 }
		).lean<
			{
				_id: ObjectId;
				createdAt?: Date;
				itemId: ObjectId;
				snapshot?: MarkRead | null;
			}[]
		>(),
		BankItemModel.find(
			{ deleted: false, locked: true, userId },
			{ ...MARK_FIELDS, depositedAt: 1, itemId: 1, lockRef: 1 }
		).lean<
			(MarkRead & {
				_id: ObjectId;
				depositedAt?: Date;
				itemId: ObjectId;
				lockRef?: { refType?: string | null } | null;
			})[]
		>(),
	]);
	return [
		...listings.map((l) => ({
			_id: l._id,
			at: l.createdAt,
			copy: listedCopy({ ...l, sellerId: userId }),
			itemId: l.itemId,
			reason: LISTED_REASON,
		})),
		...held.map((h) => ({
			_id: h._id,
			at: h.depositedAt,
			copy: { ...h, userId },
			itemId: h.itemId,
			reason: heldReason(h.lockRef?.refType),
		})),
	];
}

/**
 * Every copy in the viewer's inventory, newest first, each with its gift
 * value and the reason it cannot be given (null when it can). Then every
 * copy the viewer owns that sits elsewhere (a market listing, a game),
 * greyed out with where it is. A copy in the viewer's own wrapped parcel is
 * added by the picker from the parcel itself.
 */
export async function listGiftable(
	userId: Id,
	minCents: number
): Promise<SantaGiftableList> {
	const [rows, held] = await Promise.all([
		InventoryItemModel.find(
			{ userId },
			{ ...MARK_FIELDS, favourite: 1, heldUntil: 1, itemId: 1 }
		)
			.sort({ _id: -1 })
			.lean<CopyRow[]>(),
		heldCopies(userId),
	]);
	if (rows.length === 0 && held.length === 0) {
		return { items: [], total: 0 };
	}
	const defs = await loadGiftDefs([
		...new Map(
			[...rows, ...held].map((r) => [String(r.itemId), r.itemId])
		).values(),
	]);
	const defOf = new Map(defs.map((d) => [String(d._id), d]));
	const [values, views, ownerHold] = await Promise.all([
		giftValues(defs),
		copyViews(
			[...rows.map((row) => ({ ...row, userId })), ...held.map((h) => h.copy)],
			userId
		),
		loadOwnerHold(userId),
	]);
	const valueFor = (itemId: ObjectId) => values.get(String(itemId)) ?? 0;
	const items = rows.map((row, i) => {
		const def = defOf.get(String(row.itemId));
		const valueCents = valueFor(row.itemId);
		const { favourite } = row;
		const hidden = hidesItem(views[i]?.wrap);
		return {
			...toParcelItem(
				{ inventoryItemId: row._id, itemId: row.itemId, valueCents },
				def,
				views[i]
			),
			addedAt: row._id.getTimestamp().toISOString(),
			blocked:
				giftRefusal(def, { favourite, hidden }, valueCents, minCents) ??
				copyHold(ownerHold, row)?.text ??
				null,
		};
	});
	for (const [i, copy] of held.entries()) {
		const def = defOf.get(String(copy.itemId));
		items.push({
			...toParcelItem(
				{
					inventoryItemId: copy._id,
					itemId: copy.itemId,
					valueCents: valueFor(copy.itemId),
				},
				def,
				views[rows.length + i]
			),
			addedAt: (copy.at ?? copy._id.getTimestamp()).toISOString(),
			blocked: def ? copy.reason : "This item is no longer in the catalogue.",
		});
	}
	return { items, total: items.length };
}
