// The item gateway for the SteamID64 written on a copy (#246). When a player
// moves to another Steam account, the locked account keeps its own medals and
// gets the old SteamID64: its rows follow, in place (same `_id`, same owner,
// same serial) and in the caller's transaction. A Bounty Head also names the
// player it is of: a deletion takes that off.
import { InventoryItemModel, type mongoose } from "@hype/db";

/** Write another SteamID64 on the copies `userId` holds. */
export async function relabelSteamId(
	userId: mongoose.Types.ObjectId,
	{ from, to }: { from: string; to: string },
	session: mongoose.ClientSession
): Promise<void> {
	await InventoryItemModel.updateMany(
		{ steamId: from, userId },
		{ $set: { steamId: to } },
		{ session, timestamps: false }
	);
}

/**
 * Take the name and SteamID64 of the player `steamId` off the Bounty Heads
 * others took of them; the heads stay. Returns how many there were.
 */
export async function forgetHeadVictim(steamId: string): Promise<number> {
	const { modifiedCount } = await InventoryItemModel.updateMany(
		{
			// `$type` as in the partial index, so the query can use it.
			"bountyHead.claimEventId": { $type: "string" },
			"bountyHead.victimSteamId": steamId,
		},
		{ $set: { "bountyHead.victimName": "", "bountyHead.victimSteamId": "" } },
		{ timestamps: false }
	);
	return modifiedCount;
}
