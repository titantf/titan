// Where a ledger entry came from, as a site path: the order, trade, item,
// server, vote or game page it belongs to. Only pages that exist and show
// that thing to the viewer get a link: the player's own pages (orders,
// trades, arcade history) for the player, public pages (an item copy, a
// market item, a server, a vote) for anyone, and the admin pages that exist
// for staff. An entry with no such page has no link.
import {
	ExchangeOrderModel,
	GameEventModel,
	GameServerModel,
	InventoryItemModel,
	MarketBuyOrderModel,
	MarketListingModel,
	type mongoose,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { LISTED_SERVERS } from "../servers/servers-live";
import type { LedgerRow } from "./ledger-text";

type ObjectId = mongoose.Types.ObjectId;

/** Who reads the entries: the player themselves, or staff in the admin. */
export type LedgerAudience = "self" | "staff";

/** What the batched lookups found for one page of entries. */
export interface LinkFacts {
	/** Market listing → its store item. */
	listingItems: Map<string, string>;
	/** Open buy orders (the rest are closed). */
	openBuyOrders: Set<string>;
	/** Exchange order → its number, when the Orders page search finds it. */
	orderNumbers: Map<string, number | null>;
	/** Live inventory row → its serial. */
	rowSerials: Map<string, number>;
	/** Game event → its server, when that server is listed on the site. */
	servers: Map<string, string>;
}

export const NO_FACTS: LinkFacts = {
	listingItems: new Map(),
	openBuyOrders: new Set(),
	orderNumbers: new Map(),
	rowSerials: new Map(),
	servers: new Map(),
};

/** Pages of the player's own activity, by the ref type of the entry. */
const OWN_PAGES: Record<string, string> = {
	AdventClaim: "/advent",
	ContractRun: "/contracts",
	FarmHarvest: "/arcade/farm",
	FarmSeedBuy: "/arcade/farm",
	FortuneBoard: "/arcade/fortune",
	Lottery: "/arcade/lottery/history",
	PaymentOrder: "/billing",
	PolarOrder: "/billing",
	Safe: "/arcade/breakthesafe/history",
	SupplyOrder: "/supply/orders",
	TradeOffer: "/trading?view=history",
	WardrobeUnlock: "/wardrobe",
};

/** Pages of the player's own activity, by the start of the reason. */
const OWN_REASONS: readonly (readonly [string, string])[] = [
	["game:quests.", "/contracts/daily"],
	["site:quests.", "/contracts/daily"],
	["game:battlepass.", "/battlepass"],
	["site:battlepass.", "/battlepass"],
	["game:contracts.", "/contracts"],
	["site:contracts.", "/contracts"],
	["progression.daily.", "/dailies"],
	["referral.", "/referrals"],
	["promotion.", "/promotions"],
	["inventory.collection", "/collection"],
];

/** Pages anyone can open, by the start of the reason. */
const PUBLIC_REASONS: readonly (readonly [string, string])[] = [
	["game:challenges.", "/challenges"],
	["site:challenges.", "/challenges"],
	["chemistry.purchase", "/chemistry"],
	["community.reward", "/contracts/community"],
	["season.reward", "/leaderboards/seasons"],
];

const startOf = (
	table: readonly (readonly [string, string])[],
	reason: string
): string | null =>
	table.find(([head]) => reason.startsWith(head))?.[1] ?? null;

const serialOf = (row: LedgerRow, facts: LinkFacts): number | null => {
	const fromMeta = Number(row.meta?.serial);
	if (Number.isSafeInteger(fromMeta) && fromMeta > 0) {
		return fromMeta;
	}
	return facts.rowSerials.get(row.refId ?? "") ?? null;
};

/** A public page for the entry (any audience), or null. */
function publicHref(row: LedgerRow, facts: LinkFacts): string | null {
	const ref = row.refId ?? "";
	switch (row.refType) {
		case "MarketListing": {
			const item = facts.listingItems.get(ref);
			return item ? `/market/${item}` : null;
		}
		case "InventoryItem": {
			const serial = serialOf(row, facts);
			return serial ? `/item/${serial}` : null;
		}
		case "Vote":
			return isObjectIdString(ref) ? `/votes/${ref}` : null;
		case "CommunityChallengeWeek":
			return "/challenges";
		default:
			break;
	}
	const byReason = startOf(PUBLIC_REASONS, row.reason);
	if (byReason) {
		return byReason;
	}
	if (row.refType === "GameEvent" && !startOf(OWN_REASONS, row.reason)) {
		const server = facts.servers.get(ref);
		return server ? `/servers/${server}` : null;
	}
	return null;
}

const BUY_ORDER_VIEW: Record<string, string> = {
	"market.buyorder.cancel": "closed",
	"market.buyorder.expire": "closed",
	"market.buyorder.fill": "sold",
};

/** A page of the player's own activity for the entry, or null. */
function ownHref(row: LedgerRow, facts: LinkFacts): string | null {
	const ref = row.refId ?? "";
	if (row.refType === "ExchangeOrder") {
		const number = facts.orderNumbers.get(ref);
		return number ? `/orders?q=%23${number}` : "/orders";
	}
	if (row.refType === "MarketBuyOrder") {
		const open = facts.openBuyOrders.has(ref) ? "open" : "closed";
		return `/market/orders?view=${BUY_ORDER_VIEW[row.reason] ?? open}`;
	}
	return OWN_PAGES[row.refType ?? ""] ?? startOf(OWN_REASONS, row.reason);
}

/** An admin page for the entry, or null. */
function staffHref(row: LedgerRow): string | null {
	switch (row.refType) {
		case "ExchangeOrder":
			return `/admin/commerce/orders/${String(row.userId)}`;
		case "SupplyOrder":
			return "/admin/supply";
		default:
			return null;
	}
}

/** The link of one entry for `audience`, from facts already loaded. */
export function ledgerHref(
	row: LedgerRow,
	facts: LinkFacts,
	audience: LedgerAudience
): string | null {
	const shared = publicHref(row, facts);
	if (shared) {
		return shared;
	}
	return audience === "staff" ? staffHref(row) : ownHref(row, facts);
}

const idsOf = (rows: LedgerRow[], refType: string): string[] => [
	...new Set(
		rows
			.filter((r) => r.refType === refType && isObjectIdString(r.refId))
			.map((r) => r.refId as string)
	),
];

const none = <T>(): Promise<T[]> => Promise.resolve([]);

/** Game event → listed server, for the events of a page. */
async function eventServers(ids: string[]): Promise<Map<string, string>> {
	if (ids.length === 0) {
		return new Map();
	}
	const events = await GameEventModel.find(
		{ _id: { $in: ids } },
		{ serverId: 1 }
	).lean<{ _id: ObjectId; serverId?: ObjectId | null }[]>();
	const serverIds = [
		...new Set(events.flatMap((e) => (e.serverId ? [String(e.serverId)] : []))),
	];
	const listed = serverIds.length
		? await GameServerModel.find(
				{ ...LISTED_SERVERS, _id: { $in: serverIds } },
				{ _id: 1 }
			).lean<{ _id: ObjectId }[]>()
		: [];
	const shown = new Set(listed.map((s) => String(s._id)));
	return new Map(
		events.flatMap((e) =>
			e.serverId && shown.has(String(e.serverId))
				? [[String(e._id), String(e.serverId)] as const]
				: []
		)
	);
}

/** One batched read per collection for a whole page of entries. */
export async function loadLinkFacts(rows: LedgerRow[]): Promise<LinkFacts> {
	const rowIds = idsOf(
		rows.filter((r) => !Number(r.meta?.serial)),
		"InventoryItem"
	);
	const listingIds = idsOf(rows, "MarketListing");
	const orderIds = idsOf(rows, "ExchangeOrder");
	const buyOrderIds = idsOf(rows, "MarketBuyOrder");
	const [listings, orders, buyOrders, inventory, servers] = await Promise.all([
		listingIds.length
			? MarketListingModel.find({ _id: { $in: listingIds } }, { itemId: 1 })
					.lean<{ _id: ObjectId; itemId: ObjectId }[]>()
					.exec()
			: none<{ _id: ObjectId; itemId: ObjectId }>(),
		orderIds.length
			? ExchangeOrderModel.find(
					{ _id: { $in: orderIds } },
					{ legacyId: 1, status: 1 }
				)
					.lean<{ _id: ObjectId; legacyId?: unknown; status: string }[]>()
					.exec()
			: none<{ _id: ObjectId; legacyId?: unknown; status: string }>(),
		buyOrderIds.length
			? MarketBuyOrderModel.find(
					{ _id: { $in: buyOrderIds }, status: "open" },
					{ _id: 1 }
				)
					.lean<{ _id: ObjectId }[]>()
					.exec()
			: none<{ _id: ObjectId }>(),
		rowIds.length
			? InventoryItemModel.find(
					{ _id: { $in: rowIds }, serial: { $gt: 0 } },
					{ serial: 1 }
				)
					.lean<{ _id: ObjectId; serial: number }[]>()
					.exec()
			: none<{ _id: ObjectId; serial: number }>(),
		eventServers(idsOf(rows, "GameEvent")),
	]);
	return {
		listingItems: new Map(
			listings.map((l) => [String(l._id), String(l.itemId)])
		),
		openBuyOrders: new Set(buyOrders.map((o) => String(o._id))),
		// The Orders page opens on its history tab (every order but pending
		// ones), where the number search finds the order.
		orderNumbers: new Map(
			orders.map((o) => [
				String(o._id),
				typeof o.legacyId === "number" && o.status !== "pending"
					? o.legacyId
					: null,
			])
		),
		rowSerials: new Map(inventory.map((r) => [String(r._id), r.serial])),
		servers,
	};
}
