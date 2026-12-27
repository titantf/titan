// A member whose account is being deleted leaves their guild first. The
// deletion plans only delete rows, and `Guild.memberCount` (the seats taken,
// and the size of the weekly goals) moves only with a join or a leave: without
// this the guild lost a seat for good. An owner cannot be deleted at all
// (blocker "guild-owner"), so their row is left alone here.
import { GuildMemberModel, GuildModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { GuildLean, MemberLean } from "./dto";
import { dropInvitesOf } from "./events";
import { type ObjectId, opts, removeMember } from "./guards";
import { afterMembershipChange } from "./stats";

/**
 * Take a player out of their guild and give the seat back, without a line in
 * the guild's log: nothing may name a deleted player.
 */
export async function leaveGuildForDeletion(userId: ObjectId): Promise<void> {
	const guildId = await withTransaction(async (session) => {
		const member = await GuildMemberModel.findOne(
			{ rank: { $ne: "owner" }, userId },
			null,
			opts(session)
		).lean<MemberLean>();
		if (!member) {
			return null;
		}
		const guild = await GuildModel.findById(
			member.guildId,
			null,
			opts(session)
		).lean<GuildLean>();
		if (!guild) {
			return null;
		}
		await removeMember(guild, member, session);
		await dropInvitesOf(guild._id, userId, session);
		return guild._id;
	});
	if (guildId) {
		await afterMembershipChange(guildId);
	}
}
