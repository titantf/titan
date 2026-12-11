// Titan Farm: demo players follow each other (friends), check in, buy seeds,
// plant and water through the API. A follow's age has no API (it is the
// time it was made), so the friendships are dated back through the model:
// friends can water each other after 3 days.
import { FollowModel, mongoose } from "@hype/db";
import type { Seeder } from "../context";
import { daysAgo } from "../context";

/** Who befriends whom (both ways), by seed key. */
const FRIENDS: [string, string][] = [
	["u06", "u07"],
	["u06", "u08"],
	["u07", "u09"],
];

export async function seedFarm(s: Seeder): Promise<void> {
	for (const [a, b] of FRIENDS) {
		const ua = s.user(a);
		const ub = s.user(b);
		await s.call(ua, "PUT", `/social/follows/${ub.steamId}`, {
			following: true,
		});
		await s.call(ub, "PUT", `/social/follows/${ua.steamId}`, {
			following: true,
		});
	}
	const ids = FRIENDS.flat().map(
		(key) => new mongoose.Types.ObjectId(s.user(key).id)
	);
	// The driver call: `createdAt` is immutable through Mongoose.
	await FollowModel.collection.updateMany(
		{ followeeId: { $in: ids }, followerId: { $in: ids } },
		{ $set: { createdAt: daysAgo(4) } }
	);

	const me = s.user("u06");
	await s.attempt(me, "POST", "/farm/check-in");
	const bought = await s.attempt(me, "POST", "/farm/seeds/buy", {
		cropId: "cabbage",
		quantity: 2,
	});
	await s.attempt(me, "POST", "/farm/plant", {
		cropId: bought ? "cabbage" : "squash",
	});
	await s.attempt(me, "POST", "/farm/water", { amount: 10 });

	const friend = s.user("u07");
	await s.attempt(friend, "POST", "/farm/plant", { cropId: "squash" });
	await s.attempt(friend, "POST", "/farm/water", { amount: 10 });
	await s.attempt(s.user("u08"), "POST", "/farm/plant", { cropId: "squash" });
}
