// A member whose account is being deleted leaves their faction first, as
// guilds do (../guilds/account-deletion.ts). The deletion plans only delete
// rows, and `Faction.memberCount` (the cap guard) moves only with a join or a
// leave: without this the faction lost a place for good. An owner cannot be
// deleted at all (blocker "faction-owner"), so their row is left alone here.
import { FactionMemberModel, FactionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { FactionLean, MemberLean } from "./dto";
import { type ObjectId, opts, removeMember } from "./guards";
import { afterMembershipChange } from "./stats";

/** Take a player out of their faction and give the place back. */
export async function leaveFactionForDeletion(userId: ObjectId): Promise<void> {
	const factionId = await withTransaction(async (session) => {
		const member = await FactionMemberModel.findOne(
			{ rank: { $ne: "owner" }, userId },
			null,
			opts(session)
		).lean<MemberLean>();
		if (!member) {
			return null;
		}
		const faction = await FactionModel.findById(
			member.factionId,
			null,
			opts(session)
		).lean<FactionLean>();
		if (!faction) {
			return null;
		}
		await removeMember(faction, member, session);
		return faction._id;
	});
	if (factionId) {
		await afterMembershipChange(factionId);
	}
}
