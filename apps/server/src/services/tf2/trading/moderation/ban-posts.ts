// TF2 listings and orders of permanently banned players (#3962). A permanent
// ban closes them in its own transaction (../../../market/ban-cleanup.ts); the
// listings job closes the ones left from bans before that, or that came in
// another way. A timed ban leaves them up, like everything on the Marketplace.
//
// closedReason stays empty: the owner did not close them, and the admin counts
// of how listings close leave them out.
import {
	BanModel,
	type mongoose,
	type Tf2PostDoc,
	Tf2TradePostModel,
	UserModel,
} from "@hype/db";
import { activeBanFilter } from "@hype/db/lib/bans";

import { asFilter, LIVE_FILTER } from "../posts/post-store";

type ObjectId = mongoose.Types.ObjectId;

interface OwnerLean {
	_id: ObjectId;
	banExpires?: Date | null;
	banned?: boolean | null;
	steamId?: string | null;
}

/** Closes every live TF2 listing and order of these players; how many. */
export async function closePostsOfOwners(
	ownerIds: ObjectId[],
	now: Date,
	session?: mongoose.ClientSession
): Promise<number> {
	if (ownerIds.length === 0) {
		return 0;
	}
	const closed = await Tf2TradePostModel.updateMany(
		asFilter<Tf2PostDoc>({ ownerId: { $in: ownerIds }, status: LIVE_FILTER }),
		{ $set: { closedAt: now, status: "closed" } },
		session ? { session } : {}
	);
	return closed.modifiedCount;
}

/** Closes what permanently banned players still have up; how many. */
export async function closePostsOfBanned(now: Date): Promise<number> {
	const ownerIds = (await Tf2TradePostModel.distinct(
		"ownerId",
		asFilter<Tf2PostDoc>({ status: LIVE_FILTER })
	)) as ObjectId[];
	if (ownerIds.length === 0) {
		return 0;
	}
	const owners = await UserModel.find(
		{ _id: { $in: ownerIds } },
		{ banExpires: 1, banned: 1, steamId: 1 }
	).lean<OwnerLean[]>();
	const steamIds = owners.flatMap(({ steamId }) => (steamId ? [steamId] : []));
	const bans = await BanModel.find(
		{ ...activeBanFilter({ $in: steamIds }, now), permanent: true },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	const banned = new Set(bans.map(({ steamId }) => steamId));
	return await closePostsOfOwners(
		owners
			.filter(
				(owner) =>
					(owner.banned === true && !owner.banExpires) ||
					banned.has(owner.steamId ?? "")
			)
			.map((owner) => owner._id),
		now
	);
}
