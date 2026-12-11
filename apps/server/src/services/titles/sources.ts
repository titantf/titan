// The number behind each daily title: one bounded aggregation over one UTC
// day of the collection that already records it. Nothing is tracked for the
// titles themselves, and no number here can come from a staff grant: staff
// grants write none of these rows.
//
// Every query starts from an index on the time (declared next to the
// DailyTitle model in packages/db/src/models/titles.ts) and returns at most
// RACE_LIMIT players, best first.
import type { DailyTitleId } from "@hype/contracts/titles-catalog";
import {
	CoinflipModel,
	ContractRunModel,
	ForumCommentLikeModel,
	ForumCommentModel,
	GamePlaytimeDayModel,
	MarketListingModel,
	PostLikeModel,
	PostModel,
	ShopPurchaseModel,
	UserChallengeModel,
	XpDayModel,
} from "@hype/db";
import type { Period } from "./periods";

/** Most players one race reads (far above a day's active players). */
export const RACE_LIMIT = 2000;
const MAX_TIME_MS = 20_000;

export interface RawScore {
	/** User id or SteamID64, as the source says. */
	key: string;
	reachedAt: Date | null;
	value: number;
}

export interface Source {
	by: "steamId" | "userId";
	load: (period: Period) => Promise<RawScore[]>;
}

interface Row {
	_id: unknown;
	reachedAt?: Date | null;
	value: number;
}

/** One aggregation stage. The pipelines run on the driver (no casting is needed: they only compare dates and strings), so they are plain documents. */
type Stage = Record<string, unknown>;

interface Aggregable {
	collection: {
		aggregate: (
			pipeline: Stage[],
			options: { maxTimeMS: number }
		) => { toArray: () => Promise<unknown[]> };
	};
}

const aggregate = async <T>(model: Aggregable, pipeline: Stage[]) =>
	(await model.collection
		.aggregate(pipeline, { maxTimeMS: MAX_TIME_MS })
		.toArray()) as T[];

const toScores = (rows: Row[]): RawScore[] =>
	rows.flatMap((row) =>
		row._id && row.value > 0
			? [
					{
						key: String(row._id),
						reachedAt: row.reachedAt ?? null,
						value: row.value,
					},
				]
			: []
	);

const within = (period: Period) => ({ $gte: period.start, $lt: period.end });

const TOP: Stage[] = [{ $sort: { value: -1, _id: 1 } }, { $limit: RACE_LIMIT }];

/**
 * "To how many DIFFERENT players": one row per (who, other player) with the
 * first time it happened, then one row per player with the count. The moment
 * the player reached the count is the first time of their last new player.
 * Repeating the same pair (an alt, a friend trading back and forth) counts
 * once.
 */
const distinctOthers = (who: string, other: string, at: string): Stage[] => [
	{
		$match: {
			$expr: {
				$and: [
					{ $ne: [{ $ifNull: [`$${who}`, null] }, null] },
					{ $ne: [{ $ifNull: [`$${other}`, null] }, null] },
					{ $ne: [`$${who}`, `$${other}`] },
				],
			},
		},
	},
	{
		$group: {
			_id: { other: `$${other}`, who: `$${who}` },
			first: { $min: `$${at}` },
		},
	},
	{
		$group: {
			_id: "$_id.who",
			reachedAt: { $max: "$first" },
			value: { $sum: 1 },
		},
	},
	...TOP,
];

/** "How many": one row per player with the count and the time of the last one. */
const countPer = (who: string, at: string): Stage[] => [
	{
		$group: {
			_id: `$${who}`,
			reachedAt: { $max: `$${at}` },
			value: { $sum: 1 },
		},
	},
	...TOP,
];

const run = async (model: Aggregable, pipeline: Stage[]): Promise<RawScore[]> =>
	toScores(await aggregate<Row>(model, pipeline));

/** Gifts: shop purchases delivered to another player (Titan Plus, gift cards, a gifted cart). */
const giftGiver: Source = {
	by: "userId",
	load: (period) =>
		run(ShopPurchaseModel, [
			{
				$match: {
					createdAt: within(period),
					recipientId: { $exists: true },
				},
			},
			...distinctOthers("userId", "recipientId", "createdAt"),
		]),
};

/** XP earned in game (`XpDay.gameXp`: the reward kernel only, never packs or the book). */
const fastLearner: Source = {
	by: "steamId",
	load: (period) =>
		run(XpDayModel, [
			{ $match: { date: period.key, gameXp: { $gt: 0 } } },
			{ $project: { _id: "$steamId", value: "$gameXp" } },
			...TOP,
		]),
};

/** Seconds on a team that were not AFK (spectating does not count). */
export const PLAYED_SECONDS = {
	$max: [0, { $subtract: [{ $add: ["$red", "$blu"] }, "$afk"] }],
};

const clockPuncher: Source = {
	by: "steamId",
	load: (period) =>
		run(GamePlaytimeDayModel, [
			{ $match: { day: period.key } },
			{ $project: { _id: "$steamId", value: PLAYED_SECONDS } },
			{ $match: { value: { $gt: 0 } } },
			...TOP,
		]),
};

const contractKiller: Source = {
	by: "userId",
	load: (period) =>
		run(ContractRunModel, [
			{
				$match: {
					completedAt: within(period),
					status: { $in: ["complete", "rewarded"] },
					userId: { $ne: null },
				},
			},
			...countPer("userId", "completedAt"),
		]),
};

const taskMaster: Source = {
	by: "userId",
	load: (period) =>
		run(UserChallengeModel, [
			{ $match: { completedAt: within(period), status: "completed" } },
			...countPer("userId", "completedAt"),
		]),
};

/** Market listings sold, counted per different buyer. */
const armsDealer: Source = {
	by: "userId",
	load: (period) =>
		run(MarketListingModel, [
			{ $match: { closedAt: within(period), status: "sold" } },
			...distinctOthers("sellerId", "buyerId", "closedAt"),
		]),
};

/** Coinflips won, counted per different opponent. */
const coinShark: Source = {
	by: "userId",
	load: (period) =>
		run(CoinflipModel, [
			{ $match: { ended: true, endedAt: within(period) } },
			{
				$project: {
					endedAt: 1,
					loser: {
						$cond: [
							{ $eq: ["$winnerId", "$hostId"] },
							"$participantId",
							"$hostId",
						],
					},
					winnerId: 1,
				},
			},
			...distinctOthers("winnerId", "loser", "endedAt"),
		]),
};

/**
 * Likes given in the period, joined to what was liked (by `_id`, one indexed
 * read per like) and counted per different player who liked. A like taken
 * back before the award is gone and does not count; neither does a like on
 * something deleted, or on your own post.
 */
const likesReceived = (
	from: string,
	localField: string,
	extraMatch: Record<string, unknown>
): Stage[] => [
	{
		$lookup: {
			as: "target",
			foreignField: "_id",
			from,
			localField,
			pipeline: [{ $project: { authorId: 1, deleted: 1, kind: 1 } }],
		},
	},
	{ $unwind: "$target" },
	{ $match: { "target.deleted": 0, ...extraMatch } },
	{ $project: { authorId: "$target.authorId", createdAt: 1, userId: 1 } },
	...distinctOthers("authorId", "userId", "createdAt"),
];

const crowdPleaser: Source = {
	by: "userId",
	load: (period) =>
		run(PostLikeModel, [
			{ $match: { createdAt: within(period) } },
			...likesReceived(PostModel.collection.name, "postId", {
				"target.kind": "user",
			}),
		]),
};

const helpingHand: Source = {
	by: "userId",
	load: (period) =>
		run(ForumCommentLikeModel, [
			{ $match: { createdAt: within(period) } },
			...likesReceived(ForumCommentModel.collection.name, "commentId", {}),
		]),
};

export const DAILY_SOURCES: Readonly<Record<DailyTitleId, Source>> = {
	"arms-dealer": armsDealer,
	"clock-puncher": clockPuncher,
	"coin-shark": coinShark,
	"contract-killer": contractKiller,
	"crowd-pleaser": crowdPleaser,
	"fast-learner": fastLearner,
	"gift-giver": giftGiver,
	"helping-hand": helpingHand,
	"task-master": taskMaster,
};

/* ---------------------------------- week ---------------------------------- */

interface WeekRow {
	_id: string;
	value: number;
}

/** XP earned in game per player over the days of one week (SteamID → XP). */
export async function weekGameXp(days: string[]): Promise<Map<string, number>> {
	const rows = await aggregate<WeekRow>(XpDayModel, [
		{ $match: { date: { $in: days }, gameXp: { $gt: 0 } } },
		{ $group: { _id: "$steamId", value: { $sum: "$gameXp" } } },
	]);
	return new Map(rows.map((row) => [row._id, row.value]));
}

/** Seconds played (on a team, not AFK) per player over the days of one week. */
export async function weekPlayedSeconds(
	days: string[]
): Promise<Map<string, number>> {
	const rows = await aggregate<WeekRow>(GamePlaytimeDayModel, [
		{ $match: { day: { $in: days } } },
		{ $group: { _id: "$steamId", value: { $sum: PLAYED_SECONDS } } },
	]);
	return new Map(rows.map((row) => [row._id, row.value]));
}
