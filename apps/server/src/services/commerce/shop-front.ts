// The shop front page (#1423): today's deals (./daily-sales), the newest
// items with the Workshop creator, and what players bought most this week,
// counted from real purchases. The same for every visitor, so one answer is
// shared for a while; an item change drops it with the shop pages
// (CATALOG_CACHE_PREFIX). The daily drop comes from the Supply Store.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { SHOP_FRONT_LIMITS, type ShopFront } from "@hype/contracts/shop-front";
import {
	mongoose,
	ProfileModel,
	ShopPurchaseModel,
	StoreItemChangeModel,
	StoreItemModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { cached } from "../stats/cache";
import {
	CATALOG_CACHE_PREFIX,
	CATALOG_CACHE_TTL_MS,
	newestFirst,
} from "./catalog";
import { currentDeals } from "./daily-sales";
import { dayKey } from "./daily-sales-pick";
import { withSoldThisWeek } from "./item-sales";
import { type StoreItemLean, serializeItem } from "./items";
import { inShopFilter, isInShopNow } from "./sale-window";
import { mixNewest } from "./shop-front-pick";
import { sortBy } from "./sort";
import type { ObjectId, PipelineStage } from "./types";

const WEEK_MS = 7 * 86_400_000;
/** Newest items the New shelf picks from. */
const NEWEST_READ = 60;
/** Best sellers read: some may not be sold any more. */
const POPULAR_READ = 30;

/* ---------------------------------- deals --------------------------------- */

/** Item pictures of `images` that more than one item uses. */
async function sharedPictures(images: string[]): Promise<Set<string>> {
	const rows = await StoreItemModel.aggregate<{ _id: string }>([
		{ $match: { image: { $in: images } } },
		{ $group: { _id: "$image", n: { $sum: 1 } } },
		{ $match: { n: { $gt: 1 } } },
	]);
	return new Set(rows.map((row) => row._id));
}

async function dealsShelf(now: Date): Promise<ShopFront["deals"]> {
	const { endsAt, picks } = await currentDeals(now);
	if (picks.length === 0) {
		return null;
	}
	const images = picks.map((p) => p.item.image).filter(Boolean);
	const shared = await sharedPictures(images);
	return {
		endsAt,
		items: picks.map(({ item, pinned }) => ({
			...item,
			ownPicture: item.image !== "" && !shared.has(item.image),
			pinned,
		})),
	};
}

/* ----------------------------------- new ---------------------------------- */

/**
 * The Workshop creator's name per item. Only for a submission sent in by its
 * author: a re-upload or a suggestion does not say who made it. Without the
 * colour codes some players keep in their name.
 */
async function creatorsOf(itemIds: ObjectId[]): Promise<Map<string, string>> {
	const made = await StoreItemChangeModel.find(
		{ itemId: { $in: itemIds }, submissionId: { $type: "objectId" } },
		{ itemId: 1, submissionId: 1 }
	).lean<{ itemId: ObjectId; submissionId: ObjectId }[]>();
	if (made.length === 0) {
		return new Map();
	}
	const submissions = await WorkshopSubmissionModel.find(
		{
			_id: { $in: made.map((row) => row.submissionId) },
			author: true,
			deleted: { $ne: true },
		},
		{ userId: 1 }
	).lean<{ _id: ObjectId; userId: ObjectId }[]>();
	const profiles = await ProfileModel.find(
		{ userId: { $in: submissions.map((row) => row.userId) } },
		{ name: 1, userId: 1 }
	).lean<{ name?: string | null; userId: ObjectId }[]>();
	const nameOf = new Map(profiles.map((p) => [String(p.userId), p.name]));
	const creatorOf = new Map(
		submissions.map((row) => [String(row._id), nameOf.get(String(row.userId))])
	);
	return new Map(
		made.flatMap((row): [string, string][] => {
			const name = plainPlayerName(creatorOf.get(String(row.submissionId)));
			return name ? [[String(row.itemId), name]] : [];
		})
	);
}

async function newShelf(): Promise<ShopFront["newItems"]> {
	const newest = await StoreItemModel.aggregate<StoreItemLean>([
		{ $match: inShopFilter() },
		...newestFirst(),
		{ $limit: NEWEST_READ },
	]);
	const items = mixNewest(newest, SHOP_FRONT_LIMITS.newItems);
	const creators = await creatorsOf(items.map((item) => item._id));
	return items.map((item) => ({
		...serializeItem(item),
		creator: creators.get(String(item._id)) ?? null,
	}));
}

/* --------------------------------- popular -------------------------------- */

/**
 * Shop items by the number of players who bought them for credits in the last
 * 7 days (site and in game), then by units. Too few to be a list: empty.
 */
async function popularShelf(now: Date): Promise<ShopFront["popular"]> {
	const since = new Date(now.getTime() - WEEK_MS);
	const pipeline: PipelineStage[] = [
		{
			$match: {
				// Row ids grow with time: the id index finds the week.
				_id: {
					$gte: mongoose.Types.ObjectId.createFromTime(
						Math.floor(since.getTime() / 1000)
					),
				},
				createdAt: { $gte: since },
				currency: "credits",
				kind: { $in: ["cart", "item"] },
			},
		},
		{ $unwind: "$items" },
		{
			$group: {
				_id: "$items.itemId",
				buyers: { $addToSet: "$userId" },
				units: { $sum: 1 },
			},
		},
		{ $project: { buyers: { $size: "$buyers" }, units: 1 } },
		{ $sort: sortBy(["buyers", -1], ["units", -1], ["_id", 1]) },
		{ $limit: POPULAR_READ },
	];
	const rows = await ShopPurchaseModel.aggregate<{ _id: ObjectId }>(pipeline);
	const items = await StoreItemModel.find({
		_id: { $in: rows.map((row) => row._id) },
	}).lean<StoreItemLean[]>();
	const byId = new Map(items.map((item) => [String(item._id), item]));
	const popular = rows
		.flatMap((row) => byId.get(String(row._id)) ?? [])
		.filter((item) => isInShopNow(item, now.getTime()))
		.slice(0, SHOP_FRONT_LIMITS.popular);
	return popular.length < SHOP_FRONT_LIMITS.popularMin
		? []
		: popular.map(serializeItem);
}

/* ---------------------------------- page ---------------------------------- */

/** GET /shop/front without the shared copy. */
export async function loadShopFront(now = new Date()): Promise<ShopFront> {
	const [deals, newItems, popular] = await Promise.all([
		dealsShelf(now),
		newShelf(),
		popularShelf(now),
	]);
	const [dealItems, newRows, popularRows] = await Promise.all([
		withSoldThisWeek(deals?.items ?? []),
		withSoldThisWeek(newItems),
		withSoldThisWeek(popular),
	]);
	return {
		deals: deals && { ...deals, items: dealItems },
		newItems: newRows,
		now: now.toISOString(),
		popular: popularRows,
	};
}

/**
 * GET /shop/front. The day is part of the key, so yesterday's deals are never
 * answered after midnight; `now` is this answer's own time.
 */
export async function getShopFront(now = new Date()): Promise<ShopFront> {
	const front = await cached(
		`${CATALOG_CACHE_PREFIX}front:${dayKey(now)}`,
		CATALOG_CACHE_TTL_MS,
		() => loadShopFront(now)
	);
	return { ...front, now: now.toISOString() };
}
