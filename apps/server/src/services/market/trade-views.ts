// Reading trade offers (legacy trade.php received / sent / history tabs).

import type {
	OfferBox,
	OfferCounts,
	TradeOffer as OfferView,
} from "@hype/contracts/market";
import type { SearchedPage } from "@hype/contracts/pagination";
import type { TradeRatingValue } from "@hype/contracts/trade-reputation-limits";
import {
	TRADE_OFFER_TTL_MS,
	TradeItemModel,
	TradeOfferModel,
	TradeRatingModel,
	type TradeStatus,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorPage } from "@hype/db/lib/pagination";
import { Effect } from "effect";

import { fromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { peopleByWord } from "../core/list-search-people";
import { searchedRows } from "../core/list-search-total";
import { inventoryCopies } from "../inventory/item-copies";
import { hidesItem } from "../inventory/present-view";

import {
	asCopy,
	datedCursorEffect,
	type Id,
	loadItemViewsEffect,
	loadUserSummariesEffect,
	marketFail,
	NO_DATE,
	type ObjectId,
	toObjectId,
	unknownUser,
} from "./common";
import { offerMessage } from "./trade-message";
import { inRatingWindow, isRealTrade } from "./trade-rating-rules";
import { offeredLooks } from "./trade-seen";
import { offerTaxPercent } from "./trade-tax";

/** Lean trade offer document as read by the trade services. */
export interface OfferLean {
	_id: ObjectId;
	createdAt: Date;
	endedAt?: Date | null;
	expiresAt?: Date | null;
	gems: number;
	/** Sent as a gift (#1351). */
	gift?: boolean | null;
	legacyId?: number | string | null;
	message?: string;
	money: number;
	partnerGems: number;
	partnerId: ObjectId;
	partnerMoney: number;
	partnerSteamId?: string | null;
	/** Trade post the offer was made from (./trade-post-offers.ts). */
	postId?: ObjectId | null;
	senderId: ObjectId;
	senderSteamId?: string | null;
	/** How its items looked when the partner last got it (./trade-seen.ts). */
	shownLooks?: Record<string, string> | null;
	status: TradeStatus;
	/** Tax on the credits and gems (#147, ./trade-tax.ts); missing = 0. */
	taxPercent?: number | null;
	/** A live trade between the two test accounts (./live-trade-access.ts). */
	test?: boolean | null;
}

/** Short public reference: the legacy id, or the last 6 hex chars. */
export const tradeRef = (offer: { _id: ObjectId; legacyId?: unknown }) =>
	typeof offer.legacyId === "number" || typeof offer.legacyId === "string"
		? String(offer.legacyId)
		: String(offer._id).slice(-6).toUpperCase();

const toOfferViews = Effect.fnUntraced(function* (
	offers: OfferLean[],
	viewerId: Id
) {
	const ids = offers.map((o) => o._id);
	const tradeItems = yield* fromPromise(() =>
		TradeItemModel.find({
			tradeId: { $in: ids },
		}).lean()
	);
	const open = new Set(
		offers.filter((o) => o.status === "pending").map((o) => String(o._id))
	);
	const [items, users, copies, ratings, lookNow] = yield* Effect.all(
		[
			loadItemViewsEffect(tradeItems.map((t) => t.itemId)),
			loadUserSummariesEffect(offers.flatMap((o) => [o.senderId, o.partnerId])),
			// Each copy as it is (#1621): a present shows as one unless the
			// viewer wrapped it (#1351). A copy that is gone shows its item.
			fromPromise(() =>
				inventoryCopies(
					tradeItems.map((t) => t.inventoryItemId),
					viewerId
				)
			),
			// The ratings the viewer gave (#1695).
			fromPromise(() =>
				TradeRatingModel.find(
					{ raterId: toObjectId(viewerId), tradeId: { $in: ids } },
					{ comment: 1, tradeId: 1, value: 1 }
				).lean<
					{ comment?: string; tradeId: ObjectId; value: TradeRatingValue }[]
				>()
			),
			fromPromise(() =>
				offeredLooks(tradeItems.filter((t) => open.has(String(t.tradeId))))
			),
		],
		{ concurrency: "unbounded" }
	);
	const byTrade = new Map<string, typeof tradeItems>();
	for (const t of tradeItems) {
		const key = String(t.tradeId);
		byTrade.set(key, [...(byTrade.get(key) ?? []), t]);
	}
	const rated = new Map(ratings.map((r) => [String(r.tradeId), r]));
	const now = new Date();
	return offers.map((o): OfferView => {
		const rows = byTrade.get(String(o._id)) ?? [];
		const mine = rated.get(String(o._id));
		const taxPercent = offerTaxPercent(o);
		const pending = o.status === "pending";
		const role = String(o.senderId) === String(viewerId) ? "sender" : "partner";
		// The partner sends these back with the accept (./trade-seen.ts).
		const looks = Object.fromEntries(
			rows.flatMap((r) => {
				const look = lookNow(r);
				return look && String(r.ownerId) === String(o.senderId)
					? [[String(r.inventoryItemId), look]]
					: [];
			})
		);
		const gave = (ownerId: ObjectId) =>
			rows.some((r) => String(r.ownerId) === String(ownerId));
		const canRate =
			!mine &&
			inRatingWindow(o.endedAt, now) &&
			isRealTrade(o, {
				partner: gave(o.partnerId),
				sender: gave(o.senderId),
			});
		const side = (ownerId: ObjectId, credits: number, gems: number) => ({
			credits,
			gems,
			items: rows
				.filter((r) => String(r.ownerId) === String(ownerId))
				.map((r) => {
					const inventoryItemId = String(r.inventoryItemId);
					const copy = copies.get(inventoryItemId);
					return {
						...(pending && lookNow(r) === null ? { gone: true } : {}),
						inventoryItemId,
						item: asCopy(items.get(String(r.itemId)), copy),
						serial: hidesItem(copy?.wrap) ? null : (r.serial ?? null),
					};
				}),
			user: users.get(String(ownerId)) ?? unknownUser(ownerId),
		});
		return {
			...(canRate ? { canRate: true } : {}),
			createdAt: createdIsoOf(o),
			endedAt: o.endedAt ? o.endedAt.toISOString() : null,
			expiresAt: (
				o.expiresAt ?? new Date(o.createdAt.getTime() + TRADE_OFFER_TTL_MS)
			).toISOString(),
			...(o.gift ? { gift: true } : {}),
			id: String(o._id),
			...(pending && role === "partner" ? { looks } : {}),
			message: offerMessage(o),
			...(mine
				? { myRating: { comment: mine.comment ?? "", value: mine.value } }
				: {}),
			partner: side(o.partnerId, o.partnerMoney, o.partnerGems),
			ref: tradeRef(o),
			role,
			sender: side(o.senderId, o.money, o.gems),
			status: o.status,
			...(taxPercent > 0 ? { taxPercent } : {}),
		};
	});
});

/** The box filter, its sort field and where the other side of an offer is. */
function boxQuery(
	me: ObjectId,
	box: OfferBox
): {
	base: Record<string, unknown>;
	field: "createdAt" | "endedAt";
	others: string[];
} {
	if (box === "received") {
		return {
			base: { partnerId: me, status: "pending" },
			field: "createdAt",
			others: ["senderId"],
		};
	}
	if (box === "sent") {
		return {
			base: { senderId: me, status: "pending" },
			field: "createdAt",
			others: ["partnerId"],
		};
	}
	return {
		base: {
			$or: [{ senderId: me }, { partnerId: me }],
			status: { $ne: "pending" },
		},
		field: "endedAt",
		others: ["senderId", "partnerId"],
	};
}

/** The other players of the viewer's offers in one box (search candidates). */
async function otherPlayers(
	me: ObjectId,
	base: Record<string, unknown>,
	others: string[]
): Promise<ObjectId[]> {
	const lists = await Promise.all(
		others.map((field) =>
			TradeOfferModel.distinct(field, base).maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
		)
	);
	const ids = new Map(
		(lists.flat() as ObjectId[]).map((id) => [String(id), id])
	);
	// The viewer is on every offer: their own name must not match them all.
	ids.delete(String(me));
	return [...ids.values()];
}

/**
 * trade.php (received / sent / history), cursor paginated. `q` keeps offers
 * whose message or other player (name or SteamID) holds every word; the
 * first page of a search also counts the matches.
 */
export const listOffersEffect = Effect.fn("market.listOffers")(function* (
	viewerId: Id,
	box: OfferBox,
	cursor: string | undefined,
	limit: number,
	q = ""
) {
	const me = toObjectId(viewerId);
	const { base, field, others } = boxQuery(me, box);
	const after = yield* datedCursorEffect(cursor, field);
	const words = searchWords(q);
	const { docs, total } = yield* fromPromise(() =>
		underSearchCap(words, async () => {
			// One player's offers: the regex and the partners stay bounded.
			const people = await peopleByWord(
				words,
				words.length > 0 ? await otherPlayers(me, base, others) : [],
				"userId"
			);
			const match = {
				$and: [
					base,
					rowWordsFilter(words, {
						fields: ["message"],
						people,
						peopleFields: others,
					}),
				],
			};
			return await searchedRows(words, cursor, {
				count: () =>
					TradeOfferModel.countDocuments(match).maxTimeMS(
						LIST_SEARCH_MAX_TIME_MS
					),
				rows: () =>
					TradeOfferModel.find({ $and: [match, after] })
						.sort([
							[field, -1],
							["_id", -1],
						])
						.limit(limit + 1)
						.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
						.lean<OfferLean[]>(),
			});
		})
	);
	const page = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: d[field] ?? NO_DATE,
	}));
	const offers: SearchedPage<OfferView> = {
		items: yield* toOfferViews(page.items, viewerId),
		nextCursor: page.nextCursor,
		...total,
	};
	return offers;
});

export const listOffers = (
	viewerId: Id,
	box: OfferBox,
	cursor: string | undefined,
	limit: number,
	q = ""
): Promise<SearchedPage<OfferView>> =>
	runPromise(listOffersEffect(viewerId, box, cursor, limit, q));

/** Pending counts for the trading nav. */
export const offerCountsEffect = Effect.fn("market.offerCounts")(function* (
	viewerId: Id
) {
	const me = toObjectId(viewerId);
	const [received, sent] = yield* Effect.all(
		[
			fromPromise(() =>
				TradeOfferModel.countDocuments({ partnerId: me, status: "pending" })
			),
			fromPromise(() =>
				TradeOfferModel.countDocuments({ senderId: me, status: "pending" })
			),
		],
		{ concurrency: "unbounded" }
	);
	const counts: OfferCounts = { received, sent };
	return counts;
});

export const offerCounts = (viewerId: Id): Promise<OfferCounts> =>
	runPromise(offerCountsEffect(viewerId));

/** Single offer — participants only (no IDOR). */
export const getOfferEffect = Effect.fn("market.getOffer")(function* (
	viewerId: Id,
	offerId: Id
) {
	const me = toObjectId(viewerId);
	const offer = yield* fromPromise(() =>
		TradeOfferModel.findOne({
			_id: toObjectId(offerId),
			$or: [{ senderId: me }, { partnerId: me }],
		}).lean<OfferLean>()
	);
	const [view] = offer ? yield* toOfferViews([offer], viewerId) : [];
	if (!view) {
		return yield* marketFail(404, "NOT_FOUND", "Trade offer not found.");
	}
	return view;
});

export const getOffer = (viewerId: Id, offerId: Id): Promise<OfferView> =>
	runPromise(getOfferEffect(viewerId, offerId));
