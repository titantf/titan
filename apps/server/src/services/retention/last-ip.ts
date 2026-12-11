// One-time step: remove `lastIp` from every profile. The field held the last
// IP address the old site saw (imported); nothing has written it since the
// import, and the import no longer maps it. Counted in "count" mode; in
// "delete" mode unset in capped batches, walking `_id` once. When no profile
// has it any more, a run only counts zero.
import type { mongoose } from "@hype/db";
import { ProfileModel } from "@hype/db";
import type { RetentionLimits } from "./switch";
import { pauseBetweenBatches } from "./switch";

export interface LastIpOutcome {
	/** Profiles cleared by this run ("delete" mode). */
	cleared?: number;
	/** Profiles that still have the field after this run. */
	remaining: number;
}

const HAS_LAST_IP = { lastIp: { $exists: true } };

/** Count, or unset, `profiles.lastIp`. Touches no other field. */
export async function dropProfileLastIp(
	mode: "count" | "delete",
	limits: RetentionLimits,
	signal?: AbortSignal
): Promise<LastIpOutcome> {
	const profiles = ProfileModel.collection;
	if (mode === "count") {
		return { remaining: await profiles.countDocuments(HAS_LAST_IP) };
	}
	let cleared = 0;
	let after: mongoose.Types.ObjectId | null = null;
	while (!signal?.aborted && cleared < limits.maxPerRun) {
		const limit = Math.min(limits.batchSize, limits.maxPerRun - cleared);
		// biome-ignore lint/performance/noAwaitInLoops: keyset batches are sequential by nature
		const batch = await profiles
			.find(after ? { ...HAS_LAST_IP, _id: { $gt: after } } : HAS_LAST_IP, {
				limit,
				projection: { _id: 1 },
				sort: { _id: 1 },
			})
			.toArray();
		const ids = batch.map((p) => p._id as mongoose.Types.ObjectId);
		if (ids.length === 0) {
			break;
		}
		const result = await profiles.updateMany(
			{ _id: { $in: ids }, ...HAS_LAST_IP },
			{ $unset: { lastIp: "" } }
		);
		cleared += result.modifiedCount;
		after = ids.at(-1) ?? null;
		if (ids.length < limit) {
			break;
		}
		await pauseBetweenBatches(limits.pauseMs);
	}
	return { cleared, remaining: await profiles.countDocuments(HAS_LAST_IP) };
}
