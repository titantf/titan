// Trade posts as the API returns them: the lean document, the DTO mapping
// (item art, poster card, "no longer has this item" marks, the owner's offer
// count) and the id / share-code lookup. Reads only.

import type { AutoBumpState } from "@hype/contracts/outpost-limits";
import {
	TRADE_POST_BUMP_MINUTES,
	TRADE_POST_CODE_RE,
	type TradePost,
	type TradePostCloseReason,
	type TradePostStatus,
	type TradePostUser,
	type TradePostWantKind,
} from "@hype/contracts/trade-posts";
import {
	InventoryItemModel,
	TradeOfferModel,
	TradePostModel,
	type WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { loadUserCards, type UserCard } from "../core/user-cards";
import { brokenAmong } from "../inventory/broken";
import { inventoryCopies } from "../inventory/item-copies";
import { hidesItem } from "../inventory/present-view";
import {
	asCopy,
	type Id,
	isObjectIdString,
	loadItemViews,
	type ObjectId,
	toObjectId,
} from "./common";
import { marketPrices } from "./item-prices";
import { loadMoveRefusals, stoppedPostItem } from "./item-refusals";

export const BUMP_COOLDOWN_MS = TRADE_POST_BUMP_MINUTES * 60_000;

/** Lean trade post document as read by the trade post services. */
export interface PostLean {
	_id: ObjectId;
	allowOffers?: boolean;
	autoBump?: boolean;
	bumpedAt: Date;
	closedAt?: Date | null;
	closedReason?: TradePostCloseReason | null;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	guildId?: ObjectId | null;
	guildOnly?: boolean;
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

/** What the auto-bump switch does now; the job skips a dead post (#4301). */
function autoBumpOf(plus: boolean, dead: boolean): AutoBumpState {
	if (!plus) {
		return "paused";
	}
	return dead ? "stopped" : "on";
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
	const ownBumped = posts.filter(
		(p) =>
			p.autoBump && p.status === "open" && String(p.userId) === String(viewerId)
	);
	const [items, cards, gone, offers, copies, prices, refusals, dead] =
		await Promise.all([
			loadItemViews(itemIds),
			loadUserCards(posts.map((p) => p.userId)),
			goneItems(posts),
			pendingOfferCounts(posts, viewerId),
			// Each copy as it is (#1621): a present shows as one unless the viewer
			// wrapped it (#1351).
			inventoryCopies(
				posts.flatMap((p) => p.has.map((h) => h.inventoryItemId)),
				viewerId
			),
			marketPrices(itemIds),
			loadMoveRefusals(posts.flatMap((p) => p.has.map((h) => h.itemId))),
			deadPosts(ownBumped),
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
			...(isOwner && p.autoBump && p.status === "open"
				? { autoBump: autoBumpOf(Boolean(card?.plus), dead.has(id)) }
				: {}),
			bumpedAt: p.bumpedAt.toISOString(),
			closedAt: p.closedAt ? p.closedAt.toISOString() : null,
			closedReason: p.closedReason ?? null,
			code: p.code,
			createdAt: createdIsoOf(p),
			expiresAt: p.expiresAt.toISOString(),
			...(p.guildOnly ? { guildOnly: true } : {}),
			has: {
				credits: p.hasCredits,
				gems: p.hasGems,
				items: p.has.map((h) => {
					const inventoryItemId = String(h.inventoryItemId);
					const copy = copies.get(inventoryItemId);
					const isGone = gone.has(`${id}:${inventoryItemId}`);
					// A present's price (or that it can't be traded) would tell
					// what is in it.
					const hidden = hidesItem(copy?.wrap);
					const stopped =
						p.status !== "open" || isGone || hidden
							? undefined
							: stoppedPostItem(refusals.get(String(h.itemId)));
					return {
						gone: isGone,
						inventoryItemId,
						item: asCopy(items.get(String(h.itemId)), copy),
						...(hidden || stopped ? {} : priced(h.itemId)),
						...(stopped ? { stopped } : {}),
					};
				}),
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

/**
 * Find a post by its id or its short share code; null when neither matches.
 * Guild-only posts only with WITH_GUILD_ONLY: check the reader next
 * (./guild-posts).
 */
export async function findPostByRef(
	ref: string,
	options: Partial<typeof WITH_GUILD_ONLY> = {}
): Promise<PostLean | null> {
	if (isObjectIdString(ref)) {
		return await TradePostModel.findById(
			toObjectId(ref),
			null,
			options
		).lean<PostLean>();
	}
	if (TRADE_POST_CODE_RE.test(ref)) {
		return await TradePostModel.findOne(
			{ code: ref },
			null,
			options
		).lean<PostLean>();
	}
	return null;
}

/** True when the post lists items and every one of them has left the inventory. */
export const everyItemGone = (post: PostLean, gone: Set<string>): boolean =>
	post.has.length > 0 &&
	post.has.every((h) =>
		gone.has(`${String(post._id)}:${String(h.inventoryItemId)}`)
	);

/**
 * Ids of the open posts nobody can get anything from: they offer only items,
 * and each one left the inventory, broke or can't be traded any more (#4301).
 */
export async function deadPosts(posts: PostLean[]): Promise<Set<string>> {
	const itemsOnly = posts.filter(
		(p) => p.has.length > 0 && !(p.hasCredits > 0 || p.hasGems > 0)
	);
	const [gone, broken, refusals] = await Promise.all([
		goneItems(itemsOnly),
		brokenAmong(itemsOnly.flatMap((p) => p.has.map((h) => h.inventoryItemId))),
		loadMoveRefusals(itemsOnly.flatMap((p) => p.has.map((h) => h.itemId))),
	]);
	return new Set(
		itemsOnly
			.filter((p) =>
				p.has.every(
					(h) =>
						gone.has(`${String(p._id)}:${String(h.inventoryItemId)}`) ||
						broken.has(String(h.inventoryItemId)) ||
						stoppedPostItem(refusals.get(String(h.itemId)))
				)
			)
			.map((p) => String(p._id))
	);
}
