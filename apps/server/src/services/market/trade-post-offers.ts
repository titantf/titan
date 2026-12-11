// Trade offers made from a trade post. A post is its own, narrow permission
// to open an offer with its poster: no trade URL secret is involved or shown.
//
//   - the poster opts in per post (`allowOffers`), and the permission ends
//     when the post closes;
//   - the offer may ask only for items that are on the post (and at most the
//     credits and gems the post shows), never for the rest of the inventory;
//   - one pending offer per sender per post;
//   - everything else is the normal trade offer flow (./trades.ts): nothing
//     is held, the poster must accept, `executeOffer` re-checks ownership and
//     balances inside its transaction.
//
// `./trades.ts` calls two functions from here: `resolveOfferPartner` (who the
// offer goes to) and `markPostTraded` (inside the accept transaction).
import type {
	TradePostOffer,
	TradePostOfferContext,
	TradePostOfferState,
} from "@hype/contracts/trade-posts";
import { TRADE_POST_MAX_PENDING_OFFERS } from "@hype/contracts/trade-posts";
import {
	InventoryItemModel,
	ProfileModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";
import type { Actor, Id, ObjectId, Session } from "./common";
import {
	loadItemViews,
	loadUserSummaries,
	MarketError,
	toObjectId,
	toUserSummary,
	unknownUser,
} from "./common";
import { requireOfferPartner } from "./gift-partner";
import type { PostLean } from "./trade-post-views";
import type { OfferLean } from "./trade-views";
import { tradeRef } from "./trade-views";

/** The part of a send-offer input that decides the partner. */
interface OfferPartnerInput {
	partner: string;
	/** Set only by `POST /market/posts/:id/offers`. */
	postId?: string;
	secret: string;
	theirCredits: number;
	theirGems: number;
	theirItems: string[];
}

interface PartnerProfileLean {
	avatar?: string;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	steamId: string;
	userId: ObjectId;
}

const PROFILE_FIELDS = "userId steamId name avatar nameColor legacyId";

const posterProfile = (userId: ObjectId) =>
	ProfileModel.findOne({ userId })
		.select(PROFILE_FIELDS)
		.lean<PartnerProfileLean>();

const pendingOffersOf = (postId: ObjectId, senderId: Id) =>
	TradeOfferModel.countDocuments({
		postId,
		senderId: toObjectId(senderId),
		status: "pending",
	});

/** Why `viewerId` can or cannot open an offer from `post`. */
export async function offerStateOf(
	post: PostLean,
	viewerId: Id | null
): Promise<TradePostOfferState> {
	if (post.status !== "open") {
		return "closed";
	}
	if (viewerId === null) {
		return "signed_out";
	}
	if (String(post.userId) === String(viewerId)) {
		return "self";
	}
	if (post.allowOffers === false) {
		return "offers_off";
	}
	const pending = await pendingOffersOf(post._id, viewerId);
	return pending >= TRADE_POST_MAX_PENDING_OFFERS ? "pending" : "ok";
}

const STATE_ERRORS: Record<
	Exclude<TradePostOfferState, "ok" | "signed_out">,
	[400 | 403 | 409, string, string]
> = {
	closed: [409, "POST_CLOSED", "This trade post is closed."],
	offers_off: [
		403,
		"OFFERS_DISABLED",
		"The poster does not take offers from this post.",
	],
	pending: [
		409,
		"OFFER_PENDING",
		"You already have a pending offer on this post. Cancel it before sending another.",
	],
	self: [400, "SELF", "You cannot trade with yourself."],
};

/**
 * Who a trade offer goes to. Without `postId` this is the trade URL check
 * (partner + secret, privacy, self) as `./gift-partner.ts` applies it (the
 * exchange hub's rule for gift-only offers lives there, not here). With a
 * `postId` (set only by the post offer route) the partner is the poster of
 * that open post and the offer is limited to what the post shows.
 */
export async function resolveOfferPartner(
	actor: Actor,
	input: OfferPartnerInput
): Promise<{ profile: { steamId: string; userId: ObjectId } }> {
	if (!input.postId) {
		// The trade URL check, plus the "hub" rule for gift-only offers to a
		// player who lets anyone send them gifts (./gift-partner.ts).
		return requireOfferPartner(input, actor.userId);
	}
	const post = await TradePostModel.findById(
		toObjectId(input.postId)
	).lean<PostLean>();
	if (!post) {
		throw new MarketError(404, "NOT_FOUND", "This trade post does not exist.");
	}
	const state = await offerStateOf(post, actor.userId);
	if (state !== "ok" && state !== "signed_out") {
		const [status, code, message] = STATE_ERRORS[state];
		throw new MarketError(status, code, message);
	}
	const onPost = new Set(post.has.map((h) => String(h.inventoryItemId)));
	if (
		input.theirItems.some((id) => !onPost.has(id.toLowerCase())) ||
		input.theirCredits > post.hasCredits ||
		input.theirGems > post.hasGems
	) {
		throw new MarketError(
			400,
			"NOT_ON_POST",
			"You can only ask for the items, credits and gems shown on this post."
		);
	}
	const profile = await posterProfile(post.userId);
	if (!profile) {
		throw new MarketError(
			404,
			"PARTNER_NOT_FOUND",
			"This partner does not exist."
		);
	}
	return { profile };
}

/**
 * Inside the accept transaction: an accepted offer that was made from a post
 * marks that post traded (only if it is still open) and frees its slot.
 * Offers without a `postId`, and posts already closed, change nothing.
 */
export async function markPostTraded(
	offer: { _id: ObjectId; partnerId: ObjectId; postId?: ObjectId | null },
	session: Session
): Promise<void> {
	if (!offer.postId) {
		return;
	}
	await TradePostModel.updateOne(
		// The poster is the offer's partner (the one who just accepted).
		{ _id: offer.postId, status: "open", userId: offer.partnerId },
		{
			$set: {
				closedAt: new Date(),
				status: "traded",
				tradedOfferId: offer._id,
			},
			$unset: { slot: 1 },
		},
		{ session }
	);
}

/** What the offer builder shows for an offer from this post. */
export async function postOfferContext(
	post: PostLean,
	viewerId: Id
): Promise<TradePostOfferContext> {
	const [state, profile, rows] = await Promise.all([
		offerStateOf(post, viewerId),
		posterProfile(post.userId),
		InventoryItemModel.find(
			{
				_id: { $in: post.has.map((h) => h.inventoryItemId) },
				userId: post.userId,
			},
			{ favourite: 1, itemId: 1 }
		).lean(),
	]);
	const open = state === "ok";
	const items = await loadItemViews(rows.map((r) => r.itemId));
	const owned = new Map(rows.map((r) => [String(r._id), r]));
	return {
		canRequestCredits: open && post.hasCredits > 0,
		canRequestGems: open && post.hasGems > 0,
		// Post order; only what the poster still owns, and nothing unless open.
		items: open
			? post.has.flatMap((h) => {
					const row = owned.get(String(h.inventoryItemId));
					const item = row ? items.get(String(row.itemId)) : undefined;
					return row && item
						? [
								{
									favourite: Boolean(row.favourite),
									inventoryItemId: String(row._id),
									item,
								},
							]
						: [];
				})
			: [],
		maxCredits: open ? post.hasCredits : 0,
		maxGems: open ? post.hasGems : 0,
		partner: profile ? toUserSummary(profile) : unknownUser(post.userId),
		postId: String(post._id),
		state,
	};
}

const OFFER_LIST_MAX = 50;

/** Offers made from a post, newest first (the owner's view). */
export async function offersOfPost(
	postId: ObjectId
): Promise<TradePostOffer[]> {
	const offers = await TradeOfferModel.find(
		{ postId },
		{ createdAt: 1, legacyId: 1, senderId: 1, status: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(OFFER_LIST_MAX)
		.lean<
			Pick<
				OfferLean,
				"_id" | "createdAt" | "legacyId" | "senderId" | "status"
			>[]
		>();
	const users = await loadUserSummaries(offers.map((o) => o.senderId));
	return offers.map((o) => ({
		createdAt: o.createdAt.toISOString(),
		id: String(o._id),
		ref: tradeRef(o),
		sender: users.get(String(o.senderId)) ?? unknownUser(o.senderId),
		status: o.status,
	}));
}
