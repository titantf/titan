// Page views of an event, counted once per viewer and hour.
import { EventModel, mongoose, RateLimitModel } from "@hype/db";

const VIEW_WINDOW_MS = 60 * 60_000;

/**
 * Count a page view, at most once per viewer (user or IP) per event per hour
 * (legacy incremented on every refresh). Returns true when counted.
 */
export async function recordEventView(
	eventId: string,
	subject: string
): Promise<boolean> {
	if (!mongoose.isValidObjectId(eventId)) {
		return false;
	}
	const key = `events.view:${eventId}:${subject}`;
	const now = new Date();
	const live = { $gt: ["$resetAt", now] };
	const doc = await RateLimitModel.findOneAndUpdate(
		{ key },
		[
			{
				$set: {
					count: { $cond: [live, { $add: ["$count", 1] }, 1] },
					resetAt: {
						$cond: [live, "$resetAt", new Date(now.getTime() + VIEW_WINDOW_MS)],
					},
				},
			},
		],
		{ returnDocument: "after", updatePipeline: true, upsert: true }
	).lean<{ count: number }>();
	if (doc?.count !== 1) {
		return false;
	}
	const res = await EventModel.updateOne(
		{ _id: eventId },
		{ $inc: { views: 1 } },
		// A view is no edit: staff approve the version they read (./moderation).
		{ timestamps: false }
	);
	return res.modifiedCount === 1;
}
