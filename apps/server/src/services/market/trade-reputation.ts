// Reading trade reputation (#1695): the score and the number of trades of
// players, and a player's latest ratings. The score is public for everyone;
// the ratings are hidden with a private profile or inventory, like the trades
// (../social/profile-trades.ts).
import type {
	PlayerReputation,
	Reputations,
	TradeRating,
	TradeReputation,
} from "@hype/contracts/trade-reputation";
import type { TradeRatingValue } from "@hype/contracts/trade-reputation-limits";
import { ProfileModel, TradeOfferModel, TradeRatingModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { canViewTrades } from "../social/profile-trades";
import { canViewProfile } from "../social/profiles";
import { isModerator, type Viewer } from "../social/viewer";
import {
	loadUserSummaries,
	MarketError,
	type ObjectId,
	unknownUser,
} from "./common";
import { ratingSums, scoresOf } from "./trade-scores";

/** Ratings a page of the list holds. */
const PAGE = 10;

const none = (): TradeReputation => ({
	negative: 0,
	neutral: 0,
	positive: 0,
	score: 0,
	trades: 0,
});

/** Finished trades by player, counted on one side of the offers. */
const finishedTrades = (side: "partnerId" | "senderId", userIds: ObjectId[]) =>
	TradeOfferModel.aggregate<{ _id: ObjectId; count: number }>([
		{
			$match: {
				[side]: { $in: userIds },
				gift: { $ne: true },
				status: "accepted",
				test: { $ne: true },
			},
		},
		{ $group: { _id: `$${side}`, count: { $sum: 1 } } },
	]);

/** The reputation of each player by user id, with a zero one for the rest. */
async function reputationsOf(
	userIds: ObjectId[]
): Promise<Map<string, TradeReputation>> {
	const out = new Map(userIds.map((id) => [String(id), none()]));
	const [sums, sent, received] = await Promise.all([
		ratingSums(userIds),
		finishedTrades("senderId", userIds),
		finishedTrades("partnerId", userIds),
	]);
	for (const { _id, count } of sums) {
		const row = out.get(String(_id.ratedId));
		if (row) {
			row[_id.value] = count;
		}
	}
	for (const { _id, count } of [...sent, ...received]) {
		const row = out.get(String(_id));
		if (row) {
			row.trades += count;
		}
	}
	for (const [id, score] of scoresOf(sums)) {
		const row = out.get(id);
		if (row) {
			row.score = score;
		}
	}
	return out;
}

/** GET /api/market/reputation?players=: the scores a page shows, in one read. */
export async function readReputations(
	steamIds: readonly string[]
): Promise<Reputations> {
	if (steamIds.length === 0) {
		return { players: {} };
	}
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...steamIds] } },
		{ _id: 0, steamId: 1, userId: 1 }
	).lean<{ steamId: string; userId: ObjectId }[]>();
	const byUser = await reputationsOf(profiles.map((p) => p.userId));
	return {
		players: Object.fromEntries(
			profiles.map((p) => [p.steamId, byUser.get(String(p.userId)) ?? none()])
		),
	};
}

interface RatingRow {
	_id: ObjectId;
	comment?: string;
	counted: boolean;
	createdAt: Date;
	raterId: ObjectId;
	value: TradeRatingValue;
}

interface RatingsOwner {
	settings?: {
		privateInventory?: boolean | null;
		privateProfile?: boolean;
	} | null;
	userId: ObjectId;
}

/** What `canViewRatings` reads of a profile. */
const RATINGS_OWNER = {
	"settings.privateInventory": 1,
	"settings.privateProfile": 1,
	userId: 1,
} as const;

/**
 * May `viewer` see with whom this player traded? As on the Trades tab, which
 * is part of the profile: neither the profile nor the inventory is private.
 */
const canViewRatings = (profile: RatingsOwner, viewer: Viewer | null) =>
	canViewProfile(profile, viewer) && canViewTrades(profile, viewer);

/** A rater with a private profile or inventory, to everyone else. */
const HIDDEN_RATER = { avatar: "", name: "A player", steamId: "" };

/**
 * Which of `raterIds` this viewer may not see: a rating tells that the two
 * players traded. The rated player knows it, and staff may look.
 */
async function hiddenRaters(
	raterIds: ObjectId[],
	ratedId: ObjectId,
	viewer: Viewer | null
): Promise<Set<string>> {
	if (viewer?.id === String(ratedId)) {
		return new Set();
	}
	const rows = await ProfileModel.find(
		{
			$or: [
				{ "settings.privateInventory": true },
				{ "settings.privateProfile": true },
			],
			userId: { $in: raterIds },
		},
		RATINGS_OWNER
	).lean<RatingsOwner[]>();
	return new Set(
		rows
			.filter((row) => !canViewRatings(row, viewer))
			.map((row) => String(row.userId))
	);
}

async function ratingPage(
	userId: ObjectId,
	viewer: Viewer | null,
	cursor: string | undefined
): Promise<{ items: TradeRating[]; nextCursor: string | null }> {
	const rows = await TradeRatingModel.find({
		$and: [
			{ ratedId: userId, removedAt: null },
			cursorFilter(cursor, "createdAt", -1),
		],
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(PAGE + 1)
		.lean<RatingRow[]>();
	if (rows.length === 0) {
		return { items: [], nextCursor: null };
	}
	const page = cursorPage(rows, PAGE, (row) => ({
		id: row._id,
		v: row.createdAt,
	}));
	const raterIds = page.items.map((r) => r.raterId);
	const [raters, hidden] = await Promise.all([
		loadUserSummaries(raterIds),
		hiddenRaters(raterIds, userId, viewer),
	]);
	return {
		items: page.items.map((row) => {
			const rater = raters.get(String(row.raterId)) ?? unknownUser(row.raterId);
			return {
				comment: row.comment ?? "",
				counted: row.counted,
				createdAt: row.createdAt.toISOString(),
				id: String(row._id),
				rater: hidden.has(String(row.raterId))
					? HIDDEN_RATER
					: {
							avatar: rater.avatar,
							name: rater.name,
							steamId: rater.steamId,
						},
				value: row.value,
			};
		}),
		nextCursor: page.nextCursor,
	};
}

/** GET /api/market/reputation/:steamId: the score and the latest ratings. */
export async function playerReputation(
	steamId: string,
	viewer: Viewer | null,
	cursor?: string
): Promise<PlayerReputation> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		RATINGS_OWNER
	).lean<RatingsOwner>();
	if (!profile) {
		throw new MarketError(404, "NOT_FOUND", "Player not found.");
	}
	const { userId } = profile;
	const visible = canViewRatings(profile, viewer);
	const own = viewer?.id === String(userId);
	const [byUser, page] = await Promise.all([
		reputationsOf([userId]),
		visible
			? ratingPage(userId, viewer, cursor)
			: { items: [], nextCursor: null },
	]);
	return {
		...page,
		canRemove: isModerator(viewer) && !own,
		canReport: own,
		private: !visible,
		reputation: byUser.get(String(userId)) ?? none(),
	};
}
