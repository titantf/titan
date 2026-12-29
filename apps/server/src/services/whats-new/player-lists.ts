// What is new for one player alone (#1559): offers and answers, sales, filled
// buy orders, comments on their trades, and what waits to be claimed. Each is
// one indexed read of the player's own rows.
import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import type { CommentPageType } from "@hype/contracts/comment-pages";
import type { NewsTodo } from "@hype/contracts/whats-new";
import {
	AdventClaimModel,
	ContractRunModel,
	ExchangeOrderModel,
	MarketBuyOrderModel,
	MarketSaleModel,
	mongoose,
	PostModel,
	ProfileModel,
	ReplyModel,
	type Tf2ListingDoc,
	Tf2ListingModel,
	TradeOfferModel,
	WITH_PAGE_THREADS,
} from "@hype/db";

import { currentCalendar } from "../advent/calendar";
import { playedOn } from "../advent/playtime";
import { baseDoorState, sortedDoors, utcDayKey } from "../advent/rules";
import type { ExchangeOrderLean } from "../commerce/exchange";
import { itemDelivery } from "../commerce/item-order";
import { isLifetime } from "../commerce/plus";
import { getActiveBan } from "../core/bans";
import { getTicketSettings } from "../reward-tickets/settings";
import { blockedIdsOf } from "../social/block-checks";
import { cached } from "../stats/cache";
import { asFilter, LIVE_FILTER } from "../tf2/trading/posts/post-store";
import { type NewItem, type NewList, newOnContractMarket } from "./lists";

type Id = mongoose.Types.ObjectId;

/** More than this is a number no counter shows (99+). */
const LIMIT = 200;
const CALENDAR_TTL_MS = 60_000;

export interface NewsPlayer {
	/** The age answer on the account: games of chance are for 18 and over. */
	ageBracket?: unknown;
	/** When the account was made: a new player starts at zero. */
	createdAt?: Date | string | null;
	id: string;
	steamId?: string | null;
}

export const userObjectId = (userId: string) =>
	new mongoose.Types.ObjectId(userId);

const own =
	(read: (userId: Id, since: Date, now: Date) => Promise<NewItem[]>) =>
	async (player: NewsPlayer, since: Date): Promise<NewList> => {
		const asOf = new Date();
		return { asOf, items: await read(userObjectId(player.id), since, asOf) };
	};

/** A section with nothing to count: only a "!" while something waits. */
const claims =
	(waits: (player: NewsPlayer, now: Date) => Promise<NewsTodo | null>) =>
	async (player: NewsPlayer): Promise<NewList> => {
		const asOf = new Date();
		const todo = await waits(player, asOf);
		return { asOf, items: [], todo: todo ? [todo] : [] };
	};

/** Offers other players sent you: each waits until you answer it (#1869). */
export async function newOffers({ id }: NewsPlayer): Promise<NewList> {
	const asOf = new Date();
	const rows = await TradeOfferModel.find(
		{
			expiresAt: { $gt: asOf },
			partnerId: userObjectId(id),
			status: "pending",
		},
		{ createdAt: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(LIMIT)
		.lean<{ _id: Id; createdAt: Date }[]>();
	return {
		asOf,
		items: rows.map((row) => ({ at: row.createdAt, id: String(row._id) })),
		todo: rows.map((row) => ({ id: String(row._id), kind: "trade-offer" })),
	};
}

/** Items you withdrew whose offer waits for you on Steam (#1869). */
export async function itemOffers({ id }: NewsPlayer): Promise<NewList> {
	const asOf = new Date();
	const orders = await ExchangeOrderModel.find(
		{ "payout.state": "sent", userId: userObjectId(id) },
		{ items: 1, payout: 1, status: 1 }
	)
		.sort({ date: -1 })
		.limit(LIMIT)
		.lean<Pick<ExchangeOrderLean, "_id" | "items" | "payout" | "status">[]>();
	return {
		asOf,
		items: [],
		todo: orders
			.filter((order) => itemDelivery(order)?.step === "sent")
			.map((order) => ({ id: String(order._id), kind: "item-offer" })),
	};
}

/** Offers you sent that the other player accepted or declined. */
export const newAnswers = own(async (userId, since) => {
	const rows = await TradeOfferModel.find(
		{
			endedAt: { $gt: since },
			senderId: userId,
			status: { $in: ["accepted", "declined"] },
		},
		{ endedAt: 1 }
	)
		.sort({ endedAt: -1 })
		.limit(LIMIT)
		.lean<{ _id: Id; endedAt: Date }[]>();
	return rows.map((row) => ({ at: row.endedAt, id: String(row._id) }));
});

/** Sales the player did not make by hand: someone else completed them. */
const newSales = (
	mine: (userId: Id) => { buyerId: Id } | { sellerId: Id },
	source: "buy_order" | "listing"
) =>
	own(async (userId, since) => {
		const rows = await MarketSaleModel.find(
			{ ...mine(userId), soldAt: { $gt: since }, source },
			{ soldAt: 1 }
		)
			.sort({ soldAt: -1 })
			.limit(LIMIT)
			.lean<{ _id: Id; soldAt: Date }[]>();
		return rows.map((row) => ({ at: row.soldAt, id: String(row._id) }));
	});

export const newSold = newSales((sellerId) => ({ sellerId }), "listing");
export const newBought = newSales((buyerId) => ({ buyerId }), "buy_order");

/**
 * Buy orders whose time ran out: their credits are back in the balance. A
 * filled one shows under Bought, and you cancelled the others yourself.
 */
export const expiredOrders = own(async (userId, since) => {
	const rows = await MarketBuyOrderModel.find(
		{ closedAt: { $gt: since }, status: "expired", userId },
		{ closedAt: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(LIMIT)
		.lean<{ _id: Id; closedAt: Date }[]>();
	return rows.map((row) => ({ at: row.closedAt, id: String(row._id) }));
});

/**
 * The player's own pages `ids` that others commented on, each once. Comments
 * by players they blocked are hidden from them, so those are not news.
 */
export async function newComments(
	pageType: CommentPageType,
	ids: readonly Id[],
	userId: Id,
	since: Date
): Promise<NewItem[]> {
	if (ids.length === 0) {
		return [];
	}
	const threads = await PostModel.find(
		{
			commentCount: { $gt: 0 },
			kind: "page",
			pageId: { $in: ids.map(String) },
			pageType,
		},
		"pageId",
		WITH_PAGE_THREADS
	).lean<{ _id: Id; pageId: string }[]>();
	const pageOf = new Map(threads.map((row) => [String(row._id), row.pageId]));
	const blocked = await blockedIdsOf(userId);
	const comments = await ReplyModel.find(
		{
			authorId: { $nin: [userId, ...blocked] },
			createdAt: { $gt: since },
			deleted: 0,
			postId: { $in: threads.map((row) => row._id) },
		},
		{ createdAt: 1, postId: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(LIMIT)
		.lean<{ createdAt: Date; postId: Id }[]>();
	const newest = new Map<string, NewItem>();
	for (const { createdAt, postId } of comments) {
		const id = pageOf.get(String(postId));
		if (id && !newest.has(id)) {
			newest.set(id, { at: createdAt, id });
		}
	}
	return [...newest.values()];
}

/** Your open trades that others commented on. */
export const newOnOutpost = own(async (userId, since) => {
	const posts = await Tf2ListingModel.find(
		asFilter<Tf2ListingDoc>({
			ownerId: userId,
			status: LIVE_FILTER,
		}),
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	return await newComments(
		"trade",
		posts.map((post) => post._id),
		userId,
		since
	);
});

/** The board's new contracts, and a finished one whose reward waits. */
export async function contractMarket(player: NewsPlayer): Promise<NewList> {
	const [board, finished] = await Promise.all([
		newOnContractMarket(),
		ContractRunModel.find(
			{ status: "complete", userId: userObjectId(player.id) },
			{ contractId: 1 }
		)
			.limit(LIMIT)
			.lean<{ contractId: Id }[]>(),
	]);
	return {
		...board,
		todo: finished.map((run) => ({
			id: String(run.contractId),
			kind: "contract-reward",
		})),
	};
}

/** Reward tickets that buy Titan+ time, unless it already never ends. */
export const ticketsToRedeem = claims(async (player) => {
	const profile = await ProfileModel.findOne(
		{ userId: userObjectId(player.id) },
		{ plusUntil: 1, tickets: 1 }
	).lean<{ plusUntil?: Date | null; tickets?: number } | null>();
	const tickets = profile?.tickets ?? 0;
	if (tickets === 0 || isLifetime(profile?.plusUntil)) {
		return null;
	}
	const enough = tickets >= (await getTicketSettings()).redeemCost;
	return enough ? { id: "titan-plus", kind: "titan-plus" } : null;
});

const adventCalendar = () =>
	cached("whats-new:advent-calendar", CALENDAR_TTL_MS, () =>
		currentCalendar(new Date())
	);

/** Today's Advent door: played long enough to open it, and still shut. */
export const adventDoor = claims(async ({ id, steamId }, now) => {
	const calendar = steamId ? await adventCalendar() : null;
	if (!(steamId && calendar)) {
		return null;
	}
	const door = sortedDoors(calendar).find(
		(one) => baseDoorState(calendar, one, now) === "today"
	);
	if (!door) {
		return null;
	}
	const today = utcDayKey(now);
	const [opened, played, ban] = await Promise.all([
		AdventClaimModel.exists({
			day: door.day,
			userId: userObjectId(id),
			year: calendar.year,
		}),
		playedOn(steamId, [today]),
		getActiveBan(steamId, now),
	]);
	const canOpen =
		opened === null &&
		ban === null &&
		(played.get(today) ?? 0) >= ADVENT_PLAY_SECONDS;
	return canOpen ? { id: String(door.day), kind: "advent-door" } : null;
});
