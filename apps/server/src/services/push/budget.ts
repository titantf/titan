import { RateLimitModel } from "@hype/db";

/**
 * Take `count` from a fixed-window budget. Returns how many may be used (0
 * once the window is spent). Same store as `rateLimit()`.
 */
export async function takeBudget(
	key: string,
	count: number,
	{ limit, windowMs }: { limit: number; windowMs: number },
	now = new Date()
): Promise<number> {
	const resetAt = new Date(now.getTime() + windowMs);
	const live = { $gt: ["$resetAt", now] };
	const doc = await RateLimitModel.findOneAndUpdate(
		{ key },
		[
			{
				$set: {
					count: { $cond: [live, { $add: ["$count", count] }, count] },
					resetAt: { $cond: [live, "$resetAt", resetAt] },
				},
			},
		],
		{ returnDocument: "after", updatePipeline: true, upsert: true }
	).lean<{ count: number }>();
	const used = doc?.count ?? count;
	const before = used - count;
	return Math.max(0, Math.min(count, limit - before));
}
