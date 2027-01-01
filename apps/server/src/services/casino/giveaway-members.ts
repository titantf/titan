// Who is in the draw of a guild-only giveaway (#6337): members of its guild
// who were in it for 24 hours when they entered, as for guild XP. Whoever
// hosts or enters claims their membership (../guilds/claim).
// Database only: services/guilds/guards imports it.
import { countsForGuild } from "@hype/contracts/guilds-rules";
import {
	GiveawayEntryModel,
	GiveawayModel,
	GuildMemberModel,
	NotificationModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import type { ObjectId, Session } from "./types";

/** The notification of a new guild-only giveaway. It goes with the guild. */
export const GUILD_GIVEAWAY_NOTICE = "guild.giveaway";

/** Of these entries, the ones of players who are not in the guild any more. */
export async function entriesOutsideGuild<
	E extends { createdAt: Date; userId: ObjectId },
>(entries: readonly E[], guildId: ObjectId, session: Session): Promise<E[]> {
	const members = await GuildMemberModel.find(
		{ guildId, userId: { $in: entries.map((entry) => entry.userId) } },
		{ joinedAt: 1, userId: 1 },
		{ session }
	).lean<{ joinedAt: Date; userId: ObjectId }[]>();
	const since = new Map(
		members.map((member) => [String(member.userId), member.joinedAt.getTime()])
	);
	return entries.filter((entry) => {
		const joinedAt = since.get(String(entry.userId));
		return (
			joinedAt === undefined ||
			!countsForGuild(joinedAt, entry.createdAt.getTime())
		);
	});
}

/**
 * A player left the guild or was removed: they are out of its running
 * giveaways and lose the notifications about them. What they host goes on.
 */
export async function leaveGuildGiveaways(
	guildId: ObjectId,
	userId: ObjectId,
	session: Session
): Promise<void> {
	const running = await GiveawayModel.find(
		{ guildId, guildOnly: true, status: "active" },
		{ _id: 1 },
		{ session, ...WITH_GUILD_ONLY }
	).lean<{ _id: ObjectId }[]>();
	const entries = await GiveawayEntryModel.find(
		{ giveawayId: { $in: running.map((g) => g._id) }, userId },
		{ giveawayId: 1 },
		{ session }
	).lean<{ _id: ObjectId; giveawayId: ObjectId }[]>();
	if (entries.length > 0) {
		await GiveawayEntryModel.deleteMany(
			{ _id: { $in: entries.map((entry) => entry._id) } },
			{ session }
		);
		await GiveawayModel.updateMany(
			{
				_id: { $in: entries.map((entry) => entry.giveawayId) },
				status: "active",
			},
			{ $inc: { entryCount: -1 } },
			{ session }
		);
	}
	await NotificationModel.deleteMany(
		{ recipientId: userId, type: GUILD_GIVEAWAY_NOTICE },
		{ session }
	);
}
