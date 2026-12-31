// A player whose account is being deleted while their raid is open. The raid
// holds coins of its target, and the deletion plans only delete rows: without
// this the coins went with the raider's board (#6158).
import { FortuneBoardModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { type Board, type ObjectId, type Session, saveBoard } from "./board";
import { raidTaken } from "./pending";

/**
 * End the open raid of a player and give the crates they did not open back to
 * the target, without a hit in the target's log: nothing may name a deleted
 * player. Safe to run again: the raid leaves the board in the same transaction.
 */
export async function endRaidForDeletion(userId: ObjectId): Promise<void> {
	await withTransaction(async (session: Session) => {
		const board = await FortuneBoardModel.findOne(
			{ userId },
			{},
			{ session }
		).lean<Board>();
		const pending = board?.pending;
		if (!(board && pending?.kind === "raid")) {
			return;
		}
		const pot = pending.crates.reduce((sum, coins) => sum + coins, 0);
		await saveBoard(board, { $set: { pending: null } }, session, {
			"pending.id": pending.id,
		});
		await FortuneBoardModel.updateOne(
			{ userId: pending.targetId },
			{ $inc: { coins: pot - raidTaken(pending), v: 1 } },
			{ session }
		);
	});
}
