// A player takes back their own screenshot submission: one that waits for
// staff (it leaves the queue, and its kept files are deleted) or one staff
// turned down (it leaves their list). One on the wall or in a map's gallery
// stays: staff take those down. A deleted one still counts for the daily limit
// of the day it was sent in.
import { GALLERY_SUBMISSION_ERROR_CODES as CODES } from "@hype/contracts/gallery-submissions";
import { GallerySubmissionModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	countDeleted,
	type SubmissionRow,
	submissionNotFound,
} from "./submissions";
import { GallerySubmissionError } from "./submissions-picture";
import { wordsFor } from "./submissions-place";
import { pendingKey, submissionStores } from "./submissions-storage";
import { pendingVideoKey, videoStore } from "./videos-storage";

/** What a player may delete. "accepting" (staff are adding it) may not. */
const DELETABLE: SubmissionRow["status"][] = ["pending", "rejected"];

/**
 * Deletes submission `id` of `userId`. Throws 404 when it is not theirs (the
 * same as a missing one) and 409 when it is public or on its way there.
 */
export async function deleteMySubmission(
	userId: string,
	id: string,
	now = new Date()
): Promise<void> {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw submissionNotFound();
	}
	const theirs = { _id: id, storedAt: { $ne: null }, userId };
	const deleted = await withTransaction(async (session) => {
		// One step, so staff can't claim it for the wall in between.
		const gone = await GallerySubmissionModel.findOneAndDelete(
			{ ...theirs, status: { $in: DELETABLE } },
			{ projection: { createdAt: 1, video: 1 }, session }
		).lean<Pick<SubmissionRow, "createdAt" | "video">>();
		if (!gone) {
			const row = await GallerySubmissionModel.findOne(
				theirs,
				{ map: 1, place: 1, status: 1, video: 1 },
				{ session }
			).lean<Pick<SubmissionRow, "map" | "place" | "status" | "video">>();
			if (!row) {
				throw submissionNotFound();
			}
			throw new GallerySubmissionError(
				409,
				CODES.alreadyDecided,
				wordsFor(row).stays[
					row.status === "accepted" ? "accepted" : "accepting"
				]
			);
		}
		await countDeleted(userId, gone.createdAt, now, session);
		return gone;
	});
	// A turned down file is gone already; deleting again is harmless. When
	// this fails, the bucket deletes the file after 7 days anyway.
	const stores = submissionStores();
	await stores?.pending.delete(pendingKey(id)).catch(() => undefined);
	if (deleted.video) {
		await videoStore()
			?.remove(pendingVideoKey(id))
			.catch(() => undefined);
	}
}
