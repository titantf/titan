// Trending decay (legacy calculate_trending.php, run every 30 min):
// score = max(0, score - 2.5). Guarded per 30-minute slot so a manual re-run
// (or two schedulers) in the same slot does not decay twice.
import { FORUM_SCORE, ForumJobSlotModel, ForumThreadModel } from "@hype/db";

import { isDuplicateKey } from "./errors";

export const TRENDING_SLOT_MS = 30 * 60 * 1000;

export async function decayTrending(
	now = new Date(),
	options: { force?: boolean } = {}
): Promise<{ skipped: boolean; updated: number }> {
	const slot = Math.floor(now.getTime() / TRENDING_SLOT_MS);
	if (!options.force) {
		try {
			await ForumJobSlotModel.create({ key: `trending:${slot}` });
		} catch (error) {
			if (isDuplicateKey(error)) {
				return { skipped: true, updated: 0 };
			}
			throw error;
		}
	}
	// One atomic pipeline update: decrement and clamp at 0 (legacy: two queries).
	const res = await ForumThreadModel.updateMany(
		{ score: { $gt: 0 } },
		[
			{
				$set: {
					score: { $max: [0, { $subtract: ["$score", FORUM_SCORE.decay] }] },
				},
			},
		],
		{ updatePipeline: true }
	);
	await ForumThreadModel.updateMany(
		{ score: { $lt: 0 } },
		{ $set: { score: 0 } }
	);
	return { skipped: false, updated: res.modifiedCount };
}
