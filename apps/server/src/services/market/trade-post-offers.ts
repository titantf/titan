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
// `./trade-send.ts` calls two functions from here: `resolveOfferPartner` (who
// the offer goes to) and `assertPostOfferRoom` (inside the send transaction).
// `./trades.ts` calls `markPostTraded` (inside the accept transaction).

import {
	TRADE_POST_MAX_PENDING_OFFERS,
	TRADE_POST_OFFERS_SHOWN,
	type TradePostOffer,
	type TradePostOfferContext,
	type TradePostOfferState,
} from "@hype/contracts/trade-posts";
import {
	CheatCodeLockModel,
	InventoryItemModel,
	ProfileModel,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { brokenAmong, NOT_BROKEN } from "../inventory/broken";
import { inventoryCopies } from "../inventory/item-copies";
import { eitherBlocked } from "../social/block-checks";
import {
	type Actor,
	asCopy,
	type Id,
	loadItemViews,
	loadUserSummaries,
	MarketError,
	type ObjectId,
	type Session,
	toObjectId,
	toUserSummary,
	unknownUser,
} from "./common";
import { requireOfferPartner } from "./gift-partner";
import { assertOfferGuild, isForViewer, opensPost } from "./guild-posts";
import { copyHold, loadOwnerHold } from "./item-hold";
import { loadMoveRefusals } from "./item-refusals";
import { shareTradePost } from "./trade-post-news";
import type { PostLean } from "./trade-post-views";
import { tradeTaxPercent } from "./trade-tax";
import { type OfferLean, tradeRef } from "./trade-views";

/** The part of a send-offer input that decides the partner. */
interface OfferPartnerInput {
	myCredits: number;
	myGems: number;
	myItems: string[];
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

/** Only items on the post, and every one was switched off or broke since. */
async function nothingToTrade(post: PostLean): Promise<boolean> {
	if (post.has.length === 0 || post.hasCredits > 0 || post.hasGems > 0) {
		return false;
	}
	const [refusals, broken] = await Promise.all([
		loadMoveRefusals(post.has.map((h) => h.itemId)),
		brokenAmong(post.has.map((h) => h.inventoryItemId)),
	]);
	return post.has.every(
		(h) =>
			broken.has(String(h.inventoryItemId)) ||
			Boolean(refusals.get(String(h.itemId))?.trade)
	);
}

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
	if (await eitherBlocked(viewerId, post.userId)) {
		return "blocked";
	}
	if (!(await isForViewer(post, viewerId))) {
		return "guild";
	}
	if (await nothingToTrade(post)) {
		return "stopped";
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
	blocked: [
		403,
		"BLOCKED",
		"One of you blocked the other, so you can't trade with this player.",
	],
	closed: [409, "POST_CLOSED", "This trade post is closed."],
	guild: [
		403,
		"GUILD_ONLY",
		"Only members of the guild can make an offer from this post.",
	],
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
	stopped: [
		409,
		"NOT_TRADABLE",
		"The items of this trade post can't be traded any more.",
	],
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
		toObjectId(input.postId),
		null,
		WITH_GUILD_ONLY
	).lean<PostLean>();
	const viewer = { id: actor.userId, isStaff: false };
	if (!(post && (await opensPost(post, viewer)))) {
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
 * Inside the send transaction: both players are still in the guild of a
 * guild-only post (#6340), and the sender's pending offers on the post again.
 * Two sends of one player write the same lock row first, so one of them
 * retries (WriteConflict) and sees the other's offer. An offer with the same
 * `requestId` is this one sent twice: the insert finds that.
 */
export async function assertPostOfferRoom(
	postId: string,
	{ partnerId, senderId }: { partnerId: ObjectId; senderId: ObjectId },
	requestId: string | undefined,
	session: Session
): Promise<void> {
	await CheatCodeLockModel.updateOne(
		{ key: `post-offer:${postId}:${String(senderId)}` },
		{ $inc: { n: 1 } },
		{ session, upsert: true }
	);
	await assertOfferGuild(
		{ partnerId, postId: toObjectId(postId), senderId },
		session
	);
	const pending = await TradeOfferModel.countDocuments(
		{
			postId: toObjectId(postId),
			...(requestId ? { requestId: { $ne: requestId } } : {}),
			senderId,
			status: "pending",
		},
		{ session }
	);
	if (pending >= TRADE_POST_MAX_PENDING_OFFERS) {
		const [status, code, message] = STATE_ERRORS.pending;
		throw new MarketError(status, code, message);
	}
}

type AcceptedOffer = Pick<
	OfferLean,
	"_id" | "partnerGems" | "partnerId" | "partnerMoney" | "postId"
>;

/** The poster's items the offer asked for. */
async function askedItems(
	offer: AcceptedOffer,
	session: Session
): Promise<ObjectId[]> {
	const asked = await TradeItemModel.find(
		{ ownerId: offer.partnerId, tradeId: offer._id },
		{ inventoryItemId: 1 },
		{ session }
	).lean<{ inventoryItemId: ObjectId }[]>();
	return asked.map((row) => row.inventoryItemId);
}

/** Matches a post that still shows all the offer asked for. */
const stillShows = (offer: AcceptedOffer, items: ObjectId[]) => ({
	// `$all` of an empty list matches nothing.
	...(items.length > 0 ? { "has.inventoryItemId": { $all: items } } : {}),
	...(offer.partnerMoney > 0
		? { hasCredits: { $gte: offer.partnerMoney } }
		: {}),
	...(offer.partnerGems > 0 ? { hasGems: { $gte: offer.partnerGems } } : {}),
});

/**
 * Inside the accept transaction: an accepted offer that was made from a post
 * marks that post traded (only if it is still open) and frees its slot.
 * Offers without a `postId`, offers that asked for nothing (#4311), posts
 * already closed, and posts edited since to show something else (#3964) change
 * nothing. The feed names what was traded, not the rest of the post (#4312),
 * and nothing of a guild-only post (#6340).
 */
export async function markPostTraded(
	offer: AcceptedOffer,
	session: Session
): Promise<void> {
	if (!offer.postId) {
		return;
	}
	const items = await askedItems(offer, session);
	if (!(items.length > 0 || offer.partnerMoney > 0 || offer.partnerGems > 0)) {
		return;
	}
	const post = await TradePostModel.findOneAndUpdate(
		// The poster is the offer's partner (the one who just accepted).
		{
			...stillShows(offer, items),
			_id: offer.postId,
			status: "open",
			userId: offer.partnerId,
		},
		{
			$set: {
				closedAt: new Date(),
				status: "traded",
				tradedOfferId: offer._id,
			},
			$unset: { slot: 1 },
		},
		{ session }
	).lean<PostLean>();
	if (post && !post.guildOnly) {
		const asked = new Set(items.map(String));
		await shareTradePost(
			"trade_sold",
			{
				...post,
				has: post.has.filter((h) => asked.has(String(h.inventoryItemId))),
				hasCredits: offer.partnerMoney,
				hasGems: offer.partnerGems,
			},
			session
		);
	}
}

/** What the offer builder shows for an offer from this post. */
export async function postOfferContext(
	post: PostLean,
	viewerId: Id
): Promise<TradePostOfferContext> {
	const [taxPercent, state, profile, hold, rows] = await Promise.all([
		tradeTaxPercent(),
		offerStateOf(post, viewerId),
		posterProfile(post.userId),
		loadOwnerHold(post.userId),
		InventoryItemModel.find(
			{
				_id: { $in: post.has.map((h) => h.inventoryItemId) },
				userId: post.userId,
				...NOT_BROKEN,
			},
			{ favourite: 1, heldUntil: 1, itemId: 1 }
		).lean(),
	]);
	const open = state === "ok";
	const [items, copies, refusals] = await Promise.all([
		loadItemViews(rows.map((r) => r.itemId)),
		inventoryCopies(
			rows.map((r) => r._id),
			viewerId
		),
		loadMoveRefusals(rows.map((r) => r.itemId)),
	]);
	// Sending refuses a copy on hold (#4310).
	const free = new Map(
		rows.filter((r) => !copyHold(hold, r)).map((r) => [String(r._id), r])
	);
	return {
		canRequestCredits: open && post.hasCredits > 0,
		canRequestGems: open && post.hasGems > 0,
		// Post order; only what the poster still owns and may trade now, and
		// nothing unless open.
		items: open
			? post.has.flatMap((h) => {
					const row = free.get(String(h.inventoryItemId));
					// Gift Wrap (#1351): a present unless the viewer wrapped it.
					const item = row
						? asCopy(items.get(String(row.itemId)), copies.get(String(row._id)))
						: null;
					return row && item && !refusals.get(String(row.itemId))?.trade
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
		taxPercent,
	};
}

type ListedOffer = Pick<
	OfferLean,
	"_id" | "createdAt" | "legacyId" | "senderId" | "status"
>;

/** The newest offers of a post: those that wait for an answer, or the others. */
const newestOffers = (postId: ObjectId, waiting: boolean) =>
	TradeOfferModel.find(
		{ postId, status: waiting ? "pending" : { $ne: "pending" } },
		{ createdAt: 1, legacyId: 1, senderId: 1, status: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(TRADE_POST_OFFERS_SHOWN)
		.lean<ListedOffer[]>();

/**
 * Offers made from a post (the owner's view), newest first. Those that wait
 * for an answer stand on top, so closed ones never push them off the list (#5609).
 */
export async function offersOfPost(
	postId: ObjectId
): Promise<TradePostOffer[]> {
	const [waiting, others] = await Promise.all([
		newestOffers(postId, true),
		newestOffers(postId, false),
	]);
	// One answered between the two reads is in both.
	const listed = new Set(waiting.map((o) => String(o._id)));
	const offers = [
		...waiting,
		...others.filter((o) => !listed.has(String(o._id))),
	].slice(0, TRADE_POST_OFFERS_SHOWN);
	const users = await loadUserSummaries(offers.map((o) => o.senderId));
	return offers.map((o) => ({
		createdAt: createdIsoOf(o),
		id: String(o._id),
		ref: tradeRef(o),
		sender: users.get(String(o.senderId)) ?? unknownUser(o.senderId),
		status: o.status,
	}));
}
