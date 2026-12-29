// The trade score of players (#1695), from the ratings that count. The profile
// and the Outpost show it (./trade-reputation.ts); a withdrawal needs one
// that is not below zero (../commerce/withdrawal-rules.ts).
import {
	type TradeRatingValue,
	tradeScore,
} from "@hype/contracts/trade-reputation-limits";
import { type mongoose, TradeRatingModel } from "@hype/db";

import { transferBlocked } from "./transfer-guard";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

interface RatingSum {
	_id: { ratedId: ObjectId; value: TradeRatingValue };
	count: number;
	points: number;
}

/**
 * Ratings that count, by player and value. Those of a player who is banned or
 * has a trade ban count again when the ban ends.
 */
export async function ratingSums(
	userIds: ObjectId[],
	session?: Session
): Promise<RatingSum[]> {
	const match = { counted: true, ratedId: { $in: userIds } };
	const raters = await TradeRatingModel.distinct("raterId", match).session(
		session ?? null
	);
	// Most players were never rated: nothing to look up or add.
	if (raters.length === 0) {
		return [];
	}
	const blocked = await transferBlocked(
		raters.map((userId) => ({ userId })),
		new Date(),
		session
	);
	const left = raters.filter((_, i) => blocked[i]);
	return await TradeRatingModel.aggregate<RatingSum>([
		{ $match: { ...match, raterId: { $nin: left } } },
		{
			$group: {
				_id: { ratedId: "$ratedId", value: "$value" },
				count: { $sum: 1 },
				points: { $sum: "$points" },
			},
		},
	]).session(session ?? null);
}

/** The score by user id; a player nobody rated is not in it and has 0. */
export function scoresOf(sums: RatingSum[]): Map<string, number> {
	const points = new Map<string, number>();
	for (const sum of sums) {
		const id = String(sum._id.ratedId);
		points.set(id, (points.get(id) ?? 0) + sum.points);
	}
	return new Map([...points].map(([id, total]) => [id, tradeScore(total)]));
}

/** `scoresOf` these players, inside the caller's transaction when given. */
export const tradeScoresOf = async (
	userIds: ObjectId[],
	session?: Session
): Promise<Map<string, number>> => scoresOf(await ratingSums(userIds, session));
