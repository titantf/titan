// Auto-bump on the Outpost (#1368), for titan items and TF2 items: a listing
// with the switch on goes back to the top once its cooldown has passed, while
// its owner has Titan+. Run by jobs/outpost-auto-bump.ts.
//
// The update carries the whole condition (switch on, open, last bump older
// than the cooldown), so a second process, a run after a restart or a bump by
// hand in between never bumps a listing twice within the cooldown.
import { LIVE_STATUSES } from "@hype/contracts/tf2-trading/posts";
import {
	type mongoose,
	ProfileModel,
	Tf2TradePostModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import type { QueryFilter } from "mongoose";

import { bannedAmong } from "../core/bans";
import { tradeBannedAmong } from "../core/trade-bans";
import { BUMP_COOLDOWN_MS, deadPosts, type PostLean } from "./trade-post-views";
import { POST_EXPIRY_MS } from "./trade-post-write";

type ObjectId = mongoose.Types.ObjectId;

/** Of these players, those with Titan+ who are not banned. */
async function membersAmong(
	userIds: ObjectId[],
	now: Date
): Promise<ObjectId[]> {
	if (userIds.length === 0) {
		return [];
	}
	const members = await ProfileModel.find(
		{ plusUntil: { $gt: now }, userId: { $in: userIds } },
		{ userId: 1 }
	).lean<{ userId: ObjectId }[]>();
	const [banned, tradeBanned] = await Promise.all([
		bannedAmong(members, now),
		tradeBannedAmong(members, now),
	]);
	return members
		.filter((_, index) => !(banned[index] || tradeBanned[index]))
		.map((member) => member.userId);
}

/** Not a post whose every item is gone or can't be traded any more (#4301). */
async function bumpTitan(now: Date, due: { $lte: Date }): Promise<number> {
	const filter = { autoBump: true, bumpedAt: due, status: "open" as const };
	const owners = await membersAmong(
		(await TradePostModel.distinct("userId", filter).setOptions(
			WITH_GUILD_ONLY
		)) as ObjectId[],
		now
	);
	if (owners.length === 0) {
		return 0;
	}
	const posts = await TradePostModel.find(
		{ ...filter, userId: { $in: owners } },
		null,
		WITH_GUILD_ONLY
	).lean<PostLean[]>();
	const dead = await deadPosts(posts);
	const live = posts.filter((post) => !dead.has(String(post._id)));
	if (live.length === 0) {
		return 0;
	}
	const res = await TradePostModel.updateMany(
		{ ...filter, _id: { $in: live.map((post) => post._id) } },
		{
			$inc: { bumpCount: 1 },
			$set: {
				bumpedAt: now,
				expiresAt: new Date(now.getTime() + POST_EXPIRY_MS),
			},
		}
	);
	return res.modifiedCount;
}

/** Not a hidden listing, nor one Steam last showed without an item of it. */
async function bumpTf2(now: Date, due: { $lte: Date }): Promise<number> {
	const filter = {
		autoBump: true,
		bumpedAt: due,
		hidden: false,
		itemsGoneAt: null,
		itemsMissingAt: null,
		kind: "listing",
		status: { $in: [...LIVE_STATUSES] },
	};
	type Filter = QueryFilter<
		typeof Tf2TradePostModel extends mongoose.Model<infer Doc> ? Doc : never
	>;
	const owners = await membersAmong(
		(await Tf2TradePostModel.distinct(
			"ownerId",
			filter as Filter
		)) as ObjectId[],
		now
	);
	if (owners.length === 0) {
		return 0;
	}
	const res = await Tf2TradePostModel.updateMany(
		{ ...filter, ownerId: { $in: owners } } as Filter,
		{ $set: { bumpedAt: now, status: "bumped" } },
		// updatedAt tells the listings sweep that the trader changed something.
		{ timestamps: false }
	);
	return res.modifiedCount;
}

/** Bumps every listing that is due; how many of each kind went up. */
export async function runAutoBumps(
	now: Date
): Promise<{ tf2: number; titan: number }> {
	const due = { $lte: new Date(now.getTime() - BUMP_COOLDOWN_MS) };
	const [titan, tf2] = await Promise.all([
		bumpTitan(now, due),
		bumpTf2(now, due),
	]);
	return { tf2, titan };
}
