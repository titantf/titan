// The owner and a moderator with the same vote open: an edit saves only while
// nobody saved another one. `updatedAt` cannot tell, views and ballots move it.
import { type mongoose, VoteModel } from "@hype/db";

import {
	changedMeanwhile,
	type EditVersion,
	nextVersion,
} from "../../lib/edit-version";

/** `seen`: `editedAt` when the form opened. Not given: always saves. */
export async function saveVoteEdit(
	vote: { _id: mongoose.Types.ObjectId; editedAt?: Date | null },
	set: Record<string, unknown>,
	seen: EditVersion,
	session: mongoose.ClientSession
): Promise<void> {
	const saved = await VoteModel.updateOne(
		{
			_id: vote._id,
			// `null` finds a vote without the field, which the row type cannot say.
			...(seen === undefined ? {} : { editedAt: seen as Date }),
		},
		{ $set: { ...set, editedAt: nextVersion(seen ?? vote.editedAt) } },
		{ session }
	);
	if (saved.matchedCount === 0) {
		throw changedMeanwhile("vote");
	}
}
