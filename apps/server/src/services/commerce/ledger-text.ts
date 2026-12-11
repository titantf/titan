// Plain sentences for a player's ledger entries. The group and the base
// sentence come from the reason table (`@hype/contracts/ledger`); here the
// entries that point at a listing, a trade, a purchase or a promo code get
// the detail a player recognises ("Sold Skull Charm on the market"). Every
// lookup is by ids taken from the caller's own entries, one batched read per
// collection for a whole page.
import { plainText } from "@hype/contracts/colour-codes";
import type { LedgerItem, WalletCurrency } from "@hype/contracts/ledger";
import { ledgerRule, ledgerSentence } from "@hype/contracts/ledger";
import type { mongoose } from "@hype/db";
import {
	CouponModel,
	MarketListingModel,
	MysteryboxModel,
	ShopPurchaseModel,
	StoreItemModel,
	TradeOfferModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { loadProfileCards } from "../core/user-cards";

type ObjectId = mongoose.Types.ObjectId;

export interface LedgerRow {
	_id: ObjectId;
	balanceAfter: number;
	createdAt: Date;
	currency: WalletCurrency;
	delta: number;
	meta?: Record<string, unknown> | null;
	reason: string;
	refId?: string | null;
	refType?: string | null;
	userId: ObjectId;
}

/** Legacy item names embed `#RRGGBB` colour codes and `''` escapes. */
const cleanName = (name: string | null | undefined): string =>
	plainText(name).trim();

interface Purchase {
	count: number;
	first: string;
	recipientId: string | null;
}

interface Details {
	boxes: Map<string, string>;
	codes: Map<string, string>;
	listings: Map<string, string>;
	names: Map<string, string>;
	purchases: Map<string, Purchase>;
	/** Trade id → the other player's user id. */
	trades: Map<string, string>;
}

const idsOf = (rows: LedgerRow[], refType: string): string[] => [
	...new Set(
		rows
			.filter((r) => r.refType === refType && isObjectIdString(r.refId))
			.map((r) => r.refId as string)
	),
];

async function listingNames(ids: string[]): Promise<Map<string, string>> {
	if (ids.length === 0) {
		return new Map();
	}
	const listings = await MarketListingModel.find(
		{ _id: { $in: ids } },
		{ itemId: 1 }
	).lean<{ _id: ObjectId; itemId: ObjectId }[]>();
	const items = await StoreItemModel.find(
		{ _id: { $in: listings.map((l) => l.itemId) } },
		{ name: 1 }
	).lean<{ _id: ObjectId; name: string }[]>();
	const nameOf = new Map(items.map((i) => [String(i._id), cleanName(i.name)]));
	return new Map(
		listings.map((l) => [String(l._id), nameOf.get(String(l.itemId)) ?? ""])
	);
}

async function loadDetails(
	rows: LedgerRow[],
	viewerId: string
): Promise<Details> {
	const tradeIds = idsOf(rows, "TradeOffer");
	const purchaseIds = idsOf(rows, "ShopPurchase");
	const boxIds = idsOf(rows, "Mysterybox");
	const couponIds = idsOf(rows, "Coupon");
	const [listings, trades, purchases, boxes, coupons] = await Promise.all([
		listingNames(idsOf(rows, "MarketListing")),
		tradeIds.length
			? TradeOfferModel.find(
					{ _id: { $in: tradeIds } },
					{ partnerId: 1, senderId: 1 }
				)
					.lean<{ _id: ObjectId; partnerId: ObjectId; senderId: ObjectId }[]>()
					.exec()
			: [],
		purchaseIds.length
			? ShopPurchaseModel.find(
					{ _id: { $in: purchaseIds } },
					{ items: 1, recipientId: 1 }
				)
					.lean<
						{
							_id: ObjectId;
							items?: { name?: string }[];
							recipientId?: ObjectId | null;
						}[]
					>()
					.exec()
			: [],
		boxIds.length
			? MysteryboxModel.find({ _id: { $in: boxIds } }, { name: 1 })
					.lean<{ _id: ObjectId; name: string }[]>()
					.exec()
			: [],
		couponIds.length
			? CouponModel.find({ _id: { $in: couponIds } }, { code: 1 })
					.lean<{ _id: ObjectId; code: string }[]>()
					.exec()
			: [],
	]);
	const others = new Map(
		trades.map((t) => [
			String(t._id),
			String(String(t.senderId) === viewerId ? t.partnerId : t.senderId),
		])
	);
	const purchaseMap = new Map<string, Purchase>(
		purchases.map((p) => [
			String(p._id),
			{
				count: p.items?.length ?? 0,
				first: cleanName(p.items?.[0]?.name),
				recipientId: p.recipientId ? String(p.recipientId) : null,
			},
		])
	);
	const cards = await loadProfileCards([
		...others.values(),
		...[...purchaseMap.values()].map((p) => p.recipientId),
	]);
	return {
		boxes: new Map(boxes.map((b) => [String(b._id), b.name])),
		codes: new Map(coupons.map((c) => [String(c._id), c.code])),
		listings,
		names: new Map([...cards].map(([id, card]) => [id, card.name || ""])),
		purchases: purchaseMap,
		trades: others,
	};
}

const plural = (n: number, one: string, many: string) =>
	n === 1 ? one : `${n.toLocaleString("en-US")} ${many}`;

function purchaseSentence(
	row: LedgerRow,
	p: Purchase,
	d: Details
): string | null {
	const to = p.recipientId ? d.names.get(p.recipientId) : "";
	switch (row.reason) {
		case "shop.purchase":
			return p.first ? `Bought ${p.first}` : null;
		case "shop.exppack":
			if (p.count > 1) {
				return `Bought ${p.count.toLocaleString("en-US")} EXP packs`;
			}
			return p.first ? `Bought ${p.first}` : null;
		case "shop.cart":
			return p.count > 0
				? `Cart checkout: ${plural(p.count, "1 item", "items")}`
				: null;
		case "shop.cart.gift":
			return p.count > 0 && to
				? `Gifted ${plural(p.count, "1 item", "items")} to ${to}`
				: null;
		case "shop.gift.plus":
		case "shop.gift.giftcard":
			return p.first && to ? `Sent ${p.first} to ${to}` : null;
		default:
			return null;
	}
}

/** "Bought …" or "Sold …" for one side of a sale, when the row is that sale. */
function saleSentence(
	row: LedgerRow,
	name: string | undefined,
	reason: string,
	what: (name: string) => string
): string | null {
	if (!name || row.reason !== reason) {
		return null;
	}
	return `${row.delta < 0 ? "Bought" : "Sold"} ${what(name)}`;
}

/** The detailed sentence of one entry, or null when the table's sentence is all we know. */
function detailSentence(row: LedgerRow, d: Details): string | null {
	const ref = row.refId ?? "";
	switch (row.refType) {
		case "MarketListing":
			return saleSentence(
				row,
				d.listings.get(ref),
				"market.listing.buy",
				(item) => `${item} on the market`
			);
		case "Mysterybox":
			return saleSentence(
				row,
				d.boxes.get(ref),
				"market.mysterybox.buy",
				(box) => `the mystery box ${box}`
			);
		case "TradeOffer": {
			const other = d.names.get(d.trades.get(ref) ?? "");
			return other ? `Trade with ${other}` : null;
		}
		case "ShopPurchase": {
			const purchase = d.purchases.get(ref);
			return purchase ? purchaseSentence(row, purchase, d) : null;
		}
		case "Coupon": {
			const code = d.codes.get(ref);
			return code ? `Redeemed the code ${code}` : null;
		}
		case "Lottery": {
			const count = Number(row.meta?.count);
			return row.reason === "casino.lottery.tickets" && count > 1
				? `${count.toLocaleString("en-US")} lottery tickets`
				: null;
		}
		default:
			return null;
	}
}

/** Turn a page of the caller's ledger rows into wire items. */
export async function describeLedger(
	rows: LedgerRow[],
	viewerId: string
): Promise<LedgerItem[]> {
	const details = await loadDetails(rows, viewerId);
	return rows.map((row) => ({
		balanceAfter: row.balanceAfter,
		createdAt: row.createdAt.toISOString(),
		currency: row.currency,
		delta: row.delta,
		group: ledgerRule(row.reason).group,
		id: String(row._id),
		reason: row.reason,
		text: detailSentence(row, details) ?? ledgerSentence(row.reason, row.delta),
	}));
}
