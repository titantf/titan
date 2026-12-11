// Global places for the rows of a region or country board ("#3 in Europe,
// #41 globally"). One covered read of the first GLOBAL_RANK_CAP ids of the
// Global board (the {score: -1, _id: 1} index, no documents), shared by every
// scoped board for a few minutes: a scoped board never counts ranks per row.
import { GLOBAL_RANK_CAP } from "@hype/contracts/stats-regions";
import type { mongoose } from "@hype/db";
import { ProfileModel } from "@hype/db";

import { cached } from "./cache";

/** How long the id → place map is reused (the boards' own cache time). */
export const GLOBAL_RANK_TTL_MS = 5 * 60_000;

/** Profile `_id` (hex) → place on the Global board, for the first `cap` places. */
export function globalRankIndex(
	cap = GLOBAL_RANK_CAP
): Promise<Map<string, number>> {
	return cached(`lb:global-rank-index:${cap}`, GLOBAL_RANK_TTL_MS, async () => {
		const rows = await ProfileModel.find({}, { _id: 1 })
			.sort([
				["score", -1],
				["_id", 1],
			])
			.limit(cap)
			.lean<{ _id: mongoose.Types.ObjectId }[]>();
		return new Map(rows.map((row, i) => [String(row._id), i + 1]));
	});
}
