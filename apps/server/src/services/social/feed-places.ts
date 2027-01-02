// Where a player stopped reading each list of the feed (#6991), on the
// account, so the button to it is the same on every device.
import {
	FEED_PLACE_SCOPES,
	type FeedPlaces,
	isFeedPlaceKept,
} from "@hype/contracts/feed-places";
import { FeedPlacesModel, mongoose } from "@hype/db";

const owner = (userId: string) => ({
	userId: new mongoose.Types.ObjectId(userId),
});

/** The player's places of the last 30 days. */
export async function readFeedPlaces(userId: string): Promise<FeedPlaces> {
	const row = await FeedPlacesModel.findOne(owner(userId)).lean();
	const places: FeedPlaces = {};
	for (const scope of FEED_PLACE_SCOPES) {
		const place = row?.[scope];
		const savedAt = place?.savedAt.toISOString();
		if (place && savedAt && isFeedPlaceKept(savedAt, Date.now())) {
			places[scope] = {
				savedAt,
				seen: place.seen.toISOString(),
				stop: place.stop.toISOString(),
			};
		}
	}
	return places;
}

/**
 * Keeps these places and answers all of them. One that was saved later, on
 * another device, stays. A clock that runs ahead can't hold its place: no
 * time is later than now.
 */
export async function saveFeedPlaces(
	userId: string,
	places: FeedPlaces
): Promise<FeedPlaces> {
	const now = new Date();
	const past = (time: string) =>
		new Date(Math.min(Date.parse(time), now.getTime()));
	const set: Record<string, unknown> = {};
	for (const scope of FEED_PLACE_SCOPES) {
		const place = places[scope];
		if (place) {
			const savedAt = past(place.savedAt);
			const next = {
				savedAt,
				seen: past(place.seen),
				stop: past(place.stop),
			};
			const kept = { $ifNull: [`$${scope}.savedAt`, new Date(0)] };
			set[scope] = { $cond: [{ $gt: [savedAt, kept] }, next, `$${scope}`] };
		}
	}
	if (Object.keys(set).length > 0) {
		await FeedPlacesModel.updateOne(
			owner(userId),
			[{ $set: { ...set, updatedAt: now } }],
			{ updatePipeline: true, upsert: true }
		);
	}
	return readFeedPlaces(userId);
}
