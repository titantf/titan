// Trade posts as the API returns them: the lean document, the DTO mapping
// (item art, poster card, "no longer has this item" marks, the owner's offer
// count) and the id / share-code lookup. Reads only.

import {
	TRADE_POST_BUMP_MINUTES,
	TRADE_POST_CODE_RE,
	type TradePost,
	type TradePostCloseReason,
	type TradePostStatus,
	type TradePostUser,
	type TradePostWantKind,
} from "@hype/contracts/trade-posts";
import { InventoryItemModel, TradeOfferModel, TradePostModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { loadUserCards, type UserCard } from "../core/user-cards";
import {
	type Id,
	isObjectIdString,
	loadItemViews,
	type ObjectId,
	toObjectId,
} from "./common";
import { marketPrices } from "./item-prices";
import { hiddenPresents, PRESENT_ITEM } from "./present-items";

export const BUMP_COOLDOWN_MS = TRADE_POST_BUMP_MINUTES * 60_000;

/** Lean trade post document as read by the trade post services. */
export interface PostLean {
	_id: ObjectId;
	allowOffers?: boolean;
	bumpedAt: Date;
	closedAt?: Date | null;
	closedReason?: TradePostCloseReason | null;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	has: { inventoryItemId: ObjectId; itemId: ObjectId }[];
	hasCredits: number;
	hasGems: number;
	notes?: string;
	slot?: number | null;
	staffReason?: string | null;
	status: TradePostStatus;
	steamId?: string | null;
	userId: ObjectId;
	wants: {
		amount?: number | null;
		itemId?: ObjectId | null;
		kind: TradePostWantKind;
	}[];
}

const toPostUser = (card: UserCard): TradePostUser => ({
	avatar: card.avatar,
	flair: card.flair,
	legacyId: typeof card.legacyId === "number" ? card.legacyId : null,
	level: card.level,
	name: card.name || "Unknown",
	nameColor: card.nameColor,
	rebirths: card.rebirths,
	steamId: card.steamId,
	userId: card.userId,
	username: card.username,
});

const unknownPostUser = (post: PostLean): TradePostUser => ({
	avatar: "",
	flair: null,
	legacyId: null,
	level: 0,
	name: "Unknown",
	nameColor: "",
	steamId: post.steamId ?? "",
	userId: String(post.userId),
	username: null,
});

/**
 * Inventory ids (of open posts) that are no longer in their poster's
 * inventory: sold, traded, listed, used or deleted since the post was made.
 */
export async function goneItems(posts: PostLean[]): Promise<Set<string>> {
	const wanted = posts
		.filter((p) => p.status === "open")
		.flatMap((p) => p.has.map((h) => h.inventoryItemId));
	const gone = new Set<string>();
	if (wanted.length === 0) {
		return gone;
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: wanted } },
		{ userId: 1 }
	).lean();
	const owner = new Map(rows.map((r) => [String(r._id), String(r.userId)]));
	for (const post of posts) {
		if (post.status !== "open") {
			continue;
		}
		for (const h of post.has) {
			if (owner.get(String(h.inventoryItemId)) !== String(post.userId)) {
				gone.add(`${String(post._id)}:${String(h.inventoryItemId)}`);
			}
		}
	}
	return gone;
}

/** Pending offers per post, for the posts the viewer owns. */
async function pendingOfferCounts(
	posts: PostLean[],
	viewerId: Id | null
): Promise<Map<string, number>> {
	const own = viewerId
		? posts.filter((p) => String(p.userId) === String(viewerId))
		: [];
	if (own.length === 0) {
		return new Map();
	}
	const rows = await TradeOfferModel.aggregate<{ _id: ObjectId; n: number }>([
		{ $match: { postId: { $in: own.map((p) => p._id) }, status: "pending" } },
		{ $group: { _id: "$postId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** Map posts to DTOs. `viewerId` decides `isOwner` and the offer count. */
export async function toPostViews(
	posts: PostLean[],
	viewerId: Id | null
): Promise<TradePost[]> {
	if (posts.length === 0) {
		return [];
	}
	const itemIds = posts.flatMap((p) => [
		...p.has.map((h) => h.itemId),
		...p.wants.flatMap((w) => (w.itemId ? [w.itemId] : [])),
	]);
	const [items, cards, gone, offers, presents, prices] = await Promise.all([
		loadItemViews(itemIds),
		loadUserCards(posts.map((p) => p.userId)),
		goneItems(posts),
		pendingOfferCounts(posts, viewerId),
		// Gift Wrap (#1351): a present shows as one unless the viewer wrapped it.
		hiddenPresents(
			posts.flatMap((p) => p.has.map((h) => h.inventoryItemId)),
			viewerId
		),
		marketPrices(itemIds),
	]);
	/** The item's Market price as a field, left out when nobody knows one. */
	const priced = (itemId: ObjectId | null | undefined) => {
		const marketPrice = itemId ? prices.get(String(itemId)) : undefined;
		return marketPrice ? { marketPrice } : {};
	};
	return posts.map((p) => {
		const id = String(p._id);
		const isOwner = viewerId !== null && String(p.userId) === String(viewerId);
		const card = cards.get(String(p.userId));
		return {
			allowOffers: p.allowOffers !== false,
			bumpedAt: p.bumpedAt.toISOString(),
			closedAt: p.closedAt ? p.closedAt.toISOString() : null,
			closedReason: p.closedReason ?? null,
			code: p.code,
			createdAt: createdIsoOf(p),
			expiresAt: p.expiresAt.toISOString(),
			has: {
				credits: p.hasCredits,
				gems: p.hasGems,
				items: p.has.map((h) => ({
					gone: gone.has(`${id}:${String(h.inventoryItemId)}`),
					inventoryItemId: String(h.inventoryItemId),
					item: presents.has(String(h.inventoryItemId))
						? PRESENT_ITEM
						: (items.get(String(h.itemId)) ?? null),
					// A present's price would tell what is in it.
					...(presents.has(String(h.inventoryItemId)) ? {} : priced(h.itemId)),
				})),
			},
			id,
			isOwner,
			nextBumpAt: new Date(
				p.bumpedAt.getTime() + BUMP_COOLDOWN_MS
			).toISOString(),
			notes: p.notes ?? "",
			offerCount: isOwner ? (offers.get(id) ?? 0) : null,
			status: p.status,
			user: card ? toPostUser(card) : unknownPostUser(p),
			wants: p.wants.map((w) => ({
				amount:
					w.kind === "credits" || w.kind === "gems" ? (w.amount ?? 0) : null,
				item: w.itemId ? (items.get(String(w.itemId)) ?? null) : null,
				kind: w.kind,
				...priced(w.itemId),
			})),
		};
	});
}

/** One post as a DTO. */
export async function toPostView(
	post: PostLean,
	viewerId: Id | null
): Promise<TradePost> {
	const [view] = await toPostViews([post], viewerId);
	if (!view) {
		throw new Error("Trade post view missing");
	}
	return view;
}

/** Find a post by its id or its short share code; null when neither matches. */
export async function findPostByRef(ref: string): Promise<PostLean | null> {
	if (isObjectIdString(ref)) {
		return await TradePostModel.findById(toObjectId(ref)).lean<PostLean>();
	}
	if (TRADE_POST_CODE_RE.test(ref)) {
		return await TradePostModel.findOne({ code: ref }).lean<PostLean>();
	}
	return null;
}

/** True when the post lists items and every one of them has left the inventory. */
export const everyItemGone = (post: PostLean, gone: Set<string>): boolean =>
	post.has.length > 0 &&
	post.has.every((h) =>
		gone.has(`${String(post._id)}:${String(h.inventoryItemId)}`)
	);
