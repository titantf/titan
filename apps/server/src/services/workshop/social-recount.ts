// Rebuilds the derived numbers of workshop votes, favourites and collections
// from their source rows (job `workshop-recount`). Run once after a deploy
// that adds a sort key or after the legacy import, and nightly against drift.
// Pure recomputation: running it twice changes nothing the second time.
import type { WorkshopFavouriteKind } from "@hype/db";
import {
	WorkshopCollectionModel,
	WorkshopFavouriteModel,
	WorkshopRatingModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { ObjectId } from "./common";
import { voteSortKeys } from "./social-rules";
import { SOCIAL_TX_RETRIES } from "./social-tx";

interface VoteCount {
	down: number;
	up: number;
}

export interface RecountResult {
	collections: number;
	collectionsFixed: number;
	submissions: number;
	submissionsFixed: number;
}

async function countVotes(): Promise<Map<string, VoteCount>> {
	const rows = await WorkshopRatingModel.aggregate<
		VoteCount & { _id: ObjectId }
	>([
		{
			$group: {
				_id: "$workshopId",
				down: { $sum: { $cond: ["$response", 0, 1] } },
				up: { $sum: { $cond: ["$response", 1, 0] } },
			},
		},
	]);
	return new Map(rows.map((r) => [String(r._id), { down: r.down, up: r.up }]));
}

async function countFavourites(
	kind: WorkshopFavouriteKind
): Promise<Map<string, number>> {
	const rows = await WorkshopFavouriteModel.aggregate<{
		_id: ObjectId;
		n: number;
	}>([{ $match: { kind } }, { $group: { _id: "$targetId", n: { $sum: 1 } } }]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/**
 * Recount one submission inside a transaction, so a vote or favourite that
 * commits at the same moment is never overwritten with a stale number (the
 * two writes conflict and one of them retries).
 */
async function fixSubmission(id: ObjectId): Promise<void> {
	await withTransaction(
		async (session) => {
			const up = await WorkshopRatingModel.countDocuments(
				{ response: true, workshopId: id },
				{ session }
			);
			const down = await WorkshopRatingModel.countDocuments(
				{ response: false, workshopId: id },
				{ session }
			);
			const favouriteCount = await WorkshopFavouriteModel.countDocuments(
				{ kind: "submission", targetId: id },
				{ session }
			);
			await WorkshopSubmissionModel.updateOne(
				{ _id: id },
				{
					$set: {
						favouriteCount,
						ratingNo: down,
						ratingYes: up,
						...voteSortKeys(up, down),
					},
				},
				{ session, timestamps: false }
			);
		},
		{ maxRetries: SOCIAL_TX_RETRIES }
	);
}

async function fixCollectionFavourites(id: ObjectId): Promise<void> {
	await withTransaction(
		async (session) => {
			const favouriteCount = await WorkshopFavouriteModel.countDocuments(
				{ kind: "collection", targetId: id },
				{ session }
			);
			await WorkshopCollectionModel.updateOne(
				{ _id: id },
				{ $set: { favouriteCount } },
				{ session, timestamps: false }
			);
		},
		{ maxRetries: SOCIAL_TX_RETRIES }
	);
}

interface CollectionCounts {
	_id: ObjectId;
	favouriteCount: number;
	itemCount: number;
	items: { submissionId: unknown }[];
	score: number;
}

/** Fixes one collection's favourites, size and score; true when any was off. */
async function recountCollection(
	collection: CollectionCounts,
	votes: Map<string, VoteCount>,
	favourites: Map<string, number>
): Promise<boolean> {
	const id = String(collection._id);
	const size = collection.items.length;
	let score = 0;
	for (const item of collection.items) {
		const count = votes.get(String(item.submissionId));
		score += count ? count.up - count.down : 0;
	}
	let fixed = false;
	if (collection.favouriteCount !== (favourites.get(id) ?? 0)) {
		await fixCollectionFavourites(collection._id);
		fixed = true;
	}
	if (collection.itemCount !== size || collection.score !== score) {
		// Only while it still holds as many items as were read: an add or
		// remove that landed since keeps its own count (next run rechecks).
		await WorkshopCollectionModel.updateOne(
			{ _id: collection._id, items: { $size: size } },
			{ $set: { itemCount: size, score } },
			{ timestamps: false }
		);
		fixed = true;
	}
	return fixed;
}

export async function recountWorkshopSocial(
	signal?: AbortSignal
): Promise<RecountResult> {
	const [votes, submissionFavs, collectionFavs] = await Promise.all([
		countVotes(),
		countFavourites("submission"),
		countFavourites("collection"),
	]);
	const result: RecountResult = {
		collections: 0,
		collectionsFixed: 0,
		submissions: 0,
		submissionsFixed: 0,
	};

	const submissions = WorkshopSubmissionModel.find({})
		.select({
			favouriteCount: 1,
			ratingNo: 1,
			ratingYes: 1,
			voteBest: 1,
			voteScore: 1,
		})
		.lean()
		.cursor();
	for await (const sub of submissions) {
		if (signal?.aborted) {
			break;
		}
		result.submissions += 1;
		const id = String(sub._id);
		const { down, up } = votes.get(id) ?? { down: 0, up: 0 };
		const keys = voteSortKeys(up, down);
		const right =
			sub.ratingYes === up &&
			sub.ratingNo === down &&
			sub.voteScore === keys.voteScore &&
			sub.voteBest === keys.voteBest &&
			sub.favouriteCount === (submissionFavs.get(id) ?? 0);
		if (!right) {
			await fixSubmission(sub._id);
			result.submissionsFixed += 1;
		}
	}

	const collections = WorkshopCollectionModel.find({ deleted: false })
		.select({ favouriteCount: 1, itemCount: 1, items: 1, score: 1 })
		.lean()
		.cursor();
	for await (const collection of collections) {
		if (signal?.aborted) {
			break;
		}
		result.collections += 1;
		if (await recountCollection(collection, votes, collectionFavs)) {
			result.collectionsFixed += 1;
		}
	}
	return result;
}
