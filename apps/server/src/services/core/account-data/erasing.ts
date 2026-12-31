// An account whose deletion runs (./requests.ts) takes on nothing new that
// other players depend on, such as a bid or an auction (#535). Two halves that
// only work together:
// - a transaction that opens such a thing writes the player's profile and asks
//   `isBeingErased` in the same transaction;
// - the run marks its row `running`, then calls `settleOpenWrites`, and only
//   then counts what is still open (./blockers.ts).
import { AccountDeletionModel, mongoose, ProfileModel } from "@hype/db";

type Id = mongoose.Types.ObjectId | string;

/**
 * A deletion run has the account, or erased a part of it before it stopped.
 * False while the request only waits: until its day the account works normally.
 */
export async function isBeingErased(
	userId: Id,
	session?: mongoose.ClientSession
): Promise<boolean> {
	const row = await AccountDeletionModel.exists({
		$or: [
			{ status: { $in: ["running", "failed"] } },
			{ noticeSavedAt: { $ne: null } },
			{ heldReason: "error" },
		],
		status: { $in: ["pending", "running", "failed"] },
		userId: new mongoose.Types.ObjectId(userId),
	}).session(session ?? null);
	return row !== null;
}

/**
 * Wait for the open transactions that wrote this profile. The database lets
 * one writer at a time have it: this write goes through after they are saved,
 * and one that began before it and writes later must start again, and then
 * sees the run.
 */
export async function settleOpenWrites(userId: Id): Promise<void> {
	await ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(userId) },
		{ $inc: { listingWrites: 1 } }
	);
}
