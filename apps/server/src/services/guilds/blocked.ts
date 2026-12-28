// What a block ends in guilds (#4423): a player cannot invite somebody across
// a block (./invites.ts), so an open invite between the two has no place any
// more. Invites other members of the same guild sent stay.
import { GuildPendingModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** Ends the open guild invites between two players, both ways. */
export async function endGuildInvites(a: ObjectId, b: ObjectId): Promise<void> {
	await GuildPendingModel.deleteMany({
		$or: [
			{ byId: a, kind: "invite", userId: b },
			{ byId: b, kind: "invite", userId: a },
		],
	});
}
