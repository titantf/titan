// What is new for one player alone (#1559): offers and answers, sales, filled
// buy orders, comments on their trades, and what waits to be claimed. Each is
// one indexed read of the player's own rows.
import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import {
	AdventClaimModel,
	ContractRunModel,
	MarketSaleModel,
	mongoose,
	ProfileModel,
	RewardTicketWalletModel,
	type Tf2CommentDoc,
	type Tf2ListingDoc,
	Tf2ListingModel,
	Tf2TradeCommentModel,
	TradeOfferModel,
} from "@hype/db";

import { currentCalendar } from "../advent/calendar";
import { playedOn } from "../advent/playtime";
import { baseDoorState, sortedDoors, utcDayKey } from "../advent/rules";
import { isLifetime } from "../commerce/plus";
import { getActiveBan } from "../core/bans";
import { getTicketSettings } from "../reward-tickets/settings";
import { cached } from "../stats/cache";
import { asFilter, LIVE_FILTER } from "../tf2/trading/posts/post-store";
import { type NewItem, type NewList, newOnContractMarket } from "./lists";

type Id = mongoose.Types.ObjectId;

/** More than this is a number no counter shows (99+). */
const LIMIT = 200;
const CALENDAR_TTL_MS = 60_000;

export interface NewsPlayer {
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
	(waits: (player: NewsPlayer, now: Date) => Promise<boolean>) =>
	async (player: NewsPlayer): Promise<NewList> => {
		const asOf = new Date();
		return { asOf, claim: await waits(player, asOf), items: [] };
	};

/** Offers other players sent you that wait for your answer. */
export const newOffers = own(async (userId, since, now) => {
	const rows = await TradeOfferModel.find(
		{
			createdAt: { $gt: since },
			expiresAt: { $gt: now },
			partnerId: userId,
			status: "pending",
		},
		{ createdAt: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(LIMIT)
		.lean<{ _id: Id; createdAt: Date }[]>();
	return rows.map((row) => ({ at: row.createdAt, id: String(row._id) }));
});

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

/** Your open trades that others commented on, each once. */
export const newOnOutpost = own(async (userId, since) => {
	const posts = await Tf2ListingModel.find(
		asFilter<Tf2ListingDoc>({
			commentCount: { $gt: 0 },
			ownerId: userId,
			status: LIVE_FILTER,
		}),
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	if (posts.length === 0) {
		return [];
	}
	const comments = await Tf2TradeCommentModel.find(
		asFilter<Tf2CommentDoc>({
			authorId: { $ne: userId },
			createdAt: { $gt: since },
			deleted: false,
			hidden: false,
			postId: { $in: posts.map((post) => post._id) },
		}),
		{ createdAt: 1, postId: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(LIMIT)
		.lean<{ createdAt: Date; postId: Id }[]>();
	const newest = new Map<string, NewItem>();
	for (const { createdAt, postId } of comments) {
		const id = String(postId);
		if (!newest.has(id)) {
			newest.set(id, { at: createdAt, id });
		}
	}
	return [...newest.values()];
});

/** The board's new contracts, and a finished one whose reward waits. */
export async function contractMarket(player: NewsPlayer): Promise<NewList> {
	const [board, finished] = await Promise.all([
		newOnContractMarket(),
		ContractRunModel.exists({
			status: "complete",
			userId: userObjectId(player.id),
		}),
	]);
	return { ...board, claim: finished !== null };
}

/** Reward tickets that buy Titan+ time, unless it already never ends. */
export const ticketsToRedeem = claims(async (player) => {
	const userId = userObjectId(player.id);
	const wallet = await RewardTicketWalletModel.findOne(
		{ userId },
		{ balance: 1 }
	).lean<{ balance: number } | null>();
	if (!(wallet && wallet.balance > 0)) {
		return false;
	}
	const [{ redeemCost }, profile] = await Promise.all([
		getTicketSettings(),
		ProfileModel.findOne({ userId }, { plusUntil: 1 }).lean<{
			plusUntil?: Date | null;
		} | null>(),
	]);
	return wallet.balance >= redeemCost && !isLifetime(profile?.plusUntil);
});

const adventCalendar = () =>
	cached("whats-new:advent-calendar", CALENDAR_TTL_MS, () =>
		currentCalendar(new Date())
	);

/** Today's Advent door: played long enough to open it, and still shut. */
export const adventDoor = claims(async ({ id, steamId }, now) => {
	const calendar = steamId ? await adventCalendar() : null;
	if (!(steamId && calendar)) {
		return false;
	}
	const door = sortedDoors(calendar).find(
		(one) => baseDoorState(calendar, one, now) === "today"
	);
	if (!door) {
		return false;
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
	return (
		opened === null &&
		ban === null &&
		(played.get(today) ?? 0) >= ADVENT_PLAY_SECONDS
	);
});
