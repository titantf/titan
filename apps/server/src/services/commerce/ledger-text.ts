// Plain sentences for a player's ledger entries. The group and the base
// sentence come from the reason table (`@hype/contracts/ledger`); here the
// entries that point at a listing, a trade, a purchase or a promo code get
// the detail a player recognises ("Sold Skull Charm on the market"). Every
// lookup is by ids taken from the page's own entries, one batched read per
// collection for a whole page. A page may mix players (the whole economy's
// ledger): each row is read from its own player's side.
import { plainText } from "@hype/contracts/colour-codes";
import {
	type LedgerCurrency,
	type LedgerItem,
	ledgerRule,
	ledgerSentence,
} from "@hype/contracts/ledger";
import {
	CouponModel,
	MarketListingModel,
	MysteryboxModel,
	type mongoose,
	ShopPurchaseModel,
	StoreItemModel,
	TradeOfferModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { isObjectIdString } from "@hype/db/lib/text";

import { loadProfileCards } from "../core/user-cards";
import { type LedgerAudience, ledgerHref, loadLinkFacts } from "./ledger-links";

type ObjectId = mongoose.Types.ObjectId;

export interface LedgerRow {
	_id: ObjectId;
	balanceAfter: number;
	createdAt: Date;
	currency: LedgerCurrency;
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
	/** Trade id → its two sides. */
	trades: Map<string, { partnerId: string; senderId: string }>;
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

/** The other side of a trade, seen from the row's player. */
const otherSide = (
	trade: { partnerId: string; senderId: string },
	row: LedgerRow
) => (trade.senderId === String(row.userId) ? trade.partnerId : trade.senderId);

async function loadDetails(rows: LedgerRow[]): Promise<Details> {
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
	const sides = new Map(
		trades.map((t) => [
			String(t._id),
			{ partnerId: String(t.partnerId), senderId: String(t.senderId) },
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
		...[...sides.values()].flatMap((t) => [t.partnerId, t.senderId]),
		...[...purchaseMap.values()].map((p) => p.recipientId),
		...rows.map(staffIdOf),
	]);
	return {
		boxes: new Map(boxes.map((b) => [String(b._id), b.name])),
		codes: new Map(coupons.map((c) => [String(c._id), c.code])),
		listings,
		names: new Map([...cards].map(([id, card]) => [id, card.name || ""])),
		purchases: purchaseMap,
		trades: sides,
	};
}

const plural = (n: number, one: string, many: string) =>
	n === 1 ? one : `${n.toLocaleString("en-US")} ${many}`;

/** A gift names who got it; one the buyer kept is a plain purchase (#6110). */
function giftSentence(
	row: LedgerRow,
	{ first, recipientId }: Purchase,
	to: string | undefined
): string | null {
	if (!first) {
		return null;
	}
	if (!recipientId || recipientId === String(row.userId)) {
		return `Bought ${first}`;
	}
	return to ? `Sent ${first} to ${to}` : null;
}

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
		case "shop.bundle":
			return p.count > 0
				? `Shop bundle: ${plural(p.count, "1 item", "items")}`
				: null;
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
		case "shop.gift.item":
			return giftSentence(row, p, to);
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

/** What a reversal could not take back, because the player had spent it. */
function ticketSentence(row: LedgerRow): string | null {
	const missing = Number(row.meta?.shortfall);
	return missing > 0
		? `${ledgerSentence(row.reason, row.delta)} (${plural(missing, "1 ticket", "tickets")} already spent)`
		: null;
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
				(box) => `the bundle ${box}`
			);
		case "TradeOffer": {
			const trade = d.trades.get(ref);
			const other = trade ? d.names.get(otherSide(trade, row)) : "";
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
		case "report":
		case "workshop":
			return ticketSentence(row);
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

/**
 * Turn a page of ledger rows into wire items (a trade names the side that is
 * not the row's player); `audience` picks the links (./ledger-links).
 */
export async function describeLedger(
	rows: LedgerRow[],
	audience: LedgerAudience = "self"
): Promise<LedgerItem[]> {
	const [details, facts] = await Promise.all([
		loadDetails(rows),
		loadLinkFacts(rows),
	]);
	return rows.map((row) => {
		const text =
			detailSentence(row, details) ?? ledgerSentence(row.reason, row.delta);
		return {
			balanceAfter: row.balanceAfter,
			createdAt: createdIsoOf(row),
			currency: row.currency,
			delta: row.delta,
			group: ledgerRule(row.reason).group,
			href: ledgerHref(row, facts, audience),
			id: String(row._id),
			reason: row.reason,
			text: audience === "staff" ? staffSentence(row, text, details) : text,
		};
	});
}

/** The staff member a row names in `meta.by` (admin adjustments), if any. */
function staffIdOf(row: LedgerRow): string | null {
	const by = row.meta?.by;
	return typeof by === "string" && isObjectIdString(by) ? by : null;
}

/**
 * Staff see who made a staff change and why: "Adjusted by Ryu: refund for
 * ticket 1234". Players keep the plain sentence.
 */
export function staffSentence(
	row: LedgerRow,
	text: string,
	details: Pick<Details, "names">
): string {
	const id = staffIdOf(row);
	if (!id) {
		return text;
	}
	const name = details.names.get(id) || "a staff member";
	const note = typeof row.meta?.note === "string" ? row.meta.note.trim() : "";
	const who =
		row.reason === "admin" ? `Adjusted by ${name}` : `${text}, by ${name}`;
	if (note) {
		return `${who}: ${note}`;
	}
	// An approval says what was approved; only a change by hand needs a reason.
	return row.refType === "report" || row.refType === "workshop"
		? who
		: `${who} (no reason given)`;
}
