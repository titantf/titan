// The guild of a player who does something that only its members may do
// (guild-only giveaways #6337 and events #6338). The claim writes their own
// member row in the transaction of the action, and leaving deletes that row,
// so of two at the same moment one runs again with what the other left behind.
// Database only: services/guilds/guards imports what imports it.
import type { GuildRank } from "@hype/contracts/guilds-limits";
import { GuildMemberModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export interface Membership {
	guildId: ObjectId;
	joinedAt: Date;
}

/** The guild a player is in (`guildId`: this one), or null. */
export async function claimMembership(
	userId: string,
	session: mongoose.ClientSession,
	guildId?: ObjectId | null
): Promise<(Membership & { rank: GuildRank }) | null> {
	return await GuildMemberModel.findOneAndUpdate(
		{ userId, ...(guildId ? { guildId } : {}) },
		{ $set: { updatedAt: new Date() } },
		{ projection: { guildId: 1, joinedAt: 1, rank: 1 }, session }
	).lean<Membership & { rank: GuildRank }>();
}
