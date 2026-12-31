// One-time data step (#4987): the hearts of the old shop favourites are on the
// wishlist now, and their players never said who may see them. Their list is
// written down as private, with the question to ask on the page. Without this
// step nobody else sees such a list either (./audience.ts), but the settings
// page would show the start of a new list. A choice that is there stays.
import { mongoose, ProfileModel, StoreFavouriteModel } from "@hype/db";

export const OLD_HEARTS_ID = "wishlist-old-hearts-private";

interface Marker {
	_id: string;
	at: Date;
	players: number;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/** How many players it was written down for; null when the step ran before. */
export async function keepOldHeartsPrivateOnce(
	now = new Date()
): Promise<number | null> {
	if (await markers().findOne({ _id: OLD_HEARTS_ID })) {
		return null;
	}
	const userIds = await StoreFavouriteModel.distinct("userId");
	const { modifiedCount } = await ProfileModel.updateMany(
		{ "settings.wishlist": null, userId: { $in: userIds } },
		{ $set: { "settings.wishlist": "private", "settings.wishlistAsk": true } }
	);
	// Two replicas at the same moment both write the same values.
	await markers().updateOne(
		{ _id: OLD_HEARTS_ID },
		{ $setOnInsert: { at: now, players: modifiedCount } },
		{ upsert: true }
	);
	return modifiedCount;
}
