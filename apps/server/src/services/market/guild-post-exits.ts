// Guild-only trade posts (#6340) when their owner leaves the guild and when it
// is disbanded: they close, and the owner is told.
// Database only: services/guilds/guards imports it.
import {
	type mongoose,
	NotificationModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { closeUpdate } from "./trade-post-close";

type ObjectId = mongoose.Types.ObjectId;

/** Close these open posts of a guild and tell each owner why. */
async function closeGuildPosts(
	filter: { guildId: ObjectId; userId?: ObjectId },
	why: string,
	session: mongoose.ClientSession
): Promise<void> {
	const posts = await TradePostModel.find(
		{ ...filter, guildOnly: true, status: "open" },
		{ code: 1, userId: 1 },
		{ session, ...WITH_GUILD_ONLY }
	).lean<{ _id: ObjectId; code: string; userId: ObjectId }[]>();
	if (posts.length === 0) {
		return;
	}
	await TradePostModel.updateMany(
		{ _id: { $in: posts.map((post) => post._id) }, status: "open" },
		closeUpdate("guild", new Date()),
		{ session }
	);
	await NotificationModel.insertMany(
		posts.map(({ _id, code, userId }) => ({
			category: "market" as const,
			message: `Your guild-only trade post closed because ${why}. You can post it again from your trade posts.`,
			payload: { href: `/market/posts/${code}`, postId: String(_id) },
			recipientId: userId,
			title: "Trade post closed",
			type: "market.post.closed",
		})),
		{ session }
	);
}

/** A player left the guild or was removed. */
export const leaveGuildPosts = (
	guildId: ObjectId,
	userId: ObjectId,
	session: mongoose.ClientSession
): Promise<void> =>
	closeGuildPosts(
		{ guildId, userId },
		"you are not in the guild any more",
		session
	);

/** The guild is disbanded. */
export const disbandGuildPosts = (
	guildId: ObjectId,
	session: mongoose.ClientSession
): Promise<void> =>
	closeGuildPosts({ guildId }, "the guild was disbanded", session);
