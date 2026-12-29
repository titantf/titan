// Telling players that the shop has news about their wishlist (#4987), the
// `wishlist-notices` job (jobs/pkg-push.ts): an item went on sale, or the shop
// sells it again after at least a day. Each has a switch of its own, and off
// means no notification at all. An item seen for the first time is only
// remembered, so nobody hears of a sale that was already there.
//
// What the shop said last time and the notifications are written in one
// transaction: a run that stops half way tells nobody, and two at the same
// moment never tell anybody twice.
import {
	type mongoose,
	NotificationModel,
	ProfileModel,
	StoreFavouriteModel,
	StoreItemModel,
	WishlistShopStateModel,
	type WishlistShopStateRow,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { type StoreItemLean, serializeItem } from "../commerce/items";
import { inShopFilter } from "../commerce/sale-window";
import {
	type ShopNews,
	type WishNoticeKind,
	wishNoticeText,
} from "./notice-text";

type ObjectId = mongoose.Types.ObjectId;

const DAY_MS = 24 * 60 * 60_000;
/** Out of the shop for less than this is not news when it is back. */
export const OUT_MS = DAY_MS;
/** One item's sales are told at most once in this time. */
export const SALE_EVERY_MS = DAY_MS;
/** Who just put it on the list has seen its price. */
export const SETTLE_MS = 10 * 60_000;
/** Players who did not open the site for this long are not told. */
export const ACTIVE_MS = 30 * DAY_MS;

export interface WishNoticeStats {
	/** Items with news. */
	items: number;
	/** Notifications written. */
	told: number;
	/** Wished items looked at. */
	watched: number;
}

type State = Omit<WishlistShopStateRow, "itemId">;

interface Change {
	/** The shop sells it again. */
	back: boolean;
	/** It costs less than last time. */
	cheaper: boolean;
	next: State;
}

/** What is new about an item since the last look. */
export function changeOf(
	was: State,
	is: { sale: number; sold: boolean },
	now: Date
): Change {
	const since = (at: Date | null) =>
		at ? now.getTime() - at.getTime() : Number.POSITIVE_INFINITY;
	const back =
		is.sold &&
		!was.sold &&
		was.outSince !== null &&
		since(was.outSince) >= OUT_MS;
	const cheaper =
		is.sold &&
		(is.sale > was.sale || (back && is.sale > 0)) &&
		since(was.saleToldAt) >= SALE_EVERY_MS;
	const outSince = was.sold ? now : was.outSince;
	return {
		back,
		cheaper,
		next: {
			outSince: is.sold ? null : outSince,
			sale: is.sold ? is.sale : was.sale,
			saleToldAt: cheaper ? now : was.saleToldAt,
			sold: is.sold,
		},
	};
}

/** What the shop sells now of the wished items. */
async function soldNow(
	itemIds: ObjectId[],
	now: Date
): Promise<Map<string, ShopNews>> {
	const docs = await StoreItemModel.find({
		...inShopFilter(now.getTime()),
		_id: { $in: itemIds },
	}).lean<StoreItemLean[]>();
	return new Map(
		docs
			.map(serializeItem)
			.filter((item) => item.saleRules?.left !== 0)
			.map((item) => [
				item.id,
				{
					id: item.id,
					inCredits: (item.currency ?? "credits") === "credits",
					name: item.name,
					price: item.price,
					sale: item.sale,
					salePrice: item.salePrice,
				},
			])
	);
}

/** Remembers what the shop says now; the items with news. */
async function lookAgain(
	itemIds: ObjectId[],
	shop: Map<string, ShopNews>,
	now: Date,
	session: mongoose.ClientSession
): Promise<Map<string, Change>> {
	await WishlistShopStateModel.deleteMany(
		{ itemId: { $nin: itemIds } },
		{ session }
	);
	const states = await WishlistShopStateModel.find({
		itemId: { $in: itemIds },
	})
		.session(session)
		.lean<WishlistShopStateRow[]>();
	const known = new Map(states.map((state) => [String(state.itemId), state]));
	const first: WishlistShopStateRow[] = [];
	const updates: Parameters<typeof WishlistShopStateModel.bulkWrite>[0] = [];
	const news = new Map<string, Change>();
	for (const itemId of itemIds) {
		const id = String(itemId);
		const item = shop.get(id);
		const is = { sale: item?.sale ?? 0, sold: item !== undefined };
		const was = known.get(id);
		if (!was) {
			first.push({
				...is,
				itemId,
				outSince: is.sold ? null : now,
				saleToldAt: null,
			});
			continue;
		}
		const change = changeOf(was, is, now);
		if (is.sold !== was.sold || change.next.sale !== was.sale) {
			updates.push({
				updateOne: { filter: { itemId }, update: { $set: change.next } },
			});
		}
		if (change.back || change.cheaper) {
			news.set(id, change);
		}
	}
	if (first.length > 0) {
		await WishlistShopStateModel.insertMany(first, { session });
	}
	if (updates.length > 0) {
		await WishlistShopStateModel.bulkWrite(updates, { session });
	}
	return news;
}

interface Reader {
	notificationPrefs?: {
		wishlistBack?: boolean | null;
		wishlistSale?: boolean | null;
	} | null;
	steamId: string;
	userId: ObjectId;
}

/** Which of its two switches the news of an item goes by, null for neither. */
function kindFor(change: Change, reader: Reader): WishNoticeKind | null {
	if (change.back && reader.notificationPrefs?.wishlistBack !== false) {
		return "back";
	}
	return change.cheaper && reader.notificationPrefs?.wishlistSale !== false
		? "sale"
		: null;
}

/** One notification per player and kind, with all of its items. */
async function noticesFor(
	news: Map<string, Change>,
	shop: Map<string, ShopNews>,
	now: Date
) {
	const wishes = await StoreFavouriteModel.find(
		{
			createdAt: { $lte: new Date(now.getTime() - SETTLE_MS) },
			itemId: { $in: [...news.keys()] },
		},
		{ itemId: 1, userId: 1 }
	).lean();
	const readers = await ProfileModel.find(
		{
			lastSeenWebAt: { $gt: new Date(now.getTime() - ACTIVE_MS) },
			userId: { $in: wishes.map((wish) => wish.userId) },
		},
		{ notificationPrefs: 1, steamId: 1, userId: 1 }
	).lean<Reader[]>();
	const itemsOf = new Map<string, string[]>();
	for (const { itemId, userId } of wishes) {
		const list = itemsOf.get(String(userId)) ?? [];
		itemsOf.set(String(userId), [...list, String(itemId)]);
	}
	return readers.flatMap((reader) => {
		const told: Record<WishNoticeKind, ShopNews[]> = { back: [], sale: [] };
		for (const id of itemsOf.get(String(reader.userId)) ?? []) {
			const change = news.get(id);
			const item = shop.get(id);
			const kind = change && kindFor(change, reader);
			if (kind && item) {
				told[kind].push(item);
			}
		}
		return (["back", "sale"] as const).flatMap((kind) => {
			const [one, ...others] = told[kind];
			if (!one) {
				return [];
			}
			return [
				{
					...wishNoticeText(kind, [one, ...others]),
					category: "store" as const,
					payload: {
						href:
							others.length === 0
								? `/shop?item=${one.id}`
								: `/u/${reader.steamId}/wishlist`,
					},
					recipientId: reader.userId,
					type: `wishlist.${kind}`,
				},
			];
		});
	});
}

/** One look at the shop. */
export async function runWishNotices(
	now = new Date()
): Promise<WishNoticeStats> {
	const itemIds: ObjectId[] = await StoreFavouriteModel.distinct("itemId");
	const shop = await soldNow(itemIds, now);
	return await withTransaction<WishNoticeStats>(async (session) => {
		const news = await lookAgain(itemIds, shop, now, session);
		const rows = news.size > 0 ? await noticesFor(news, shop, now) : [];
		if (rows.length > 0) {
			await NotificationModel.insertMany(rows, { session });
		}
		return { items: news.size, told: rows.length, watched: itemIds.length };
	});
}
