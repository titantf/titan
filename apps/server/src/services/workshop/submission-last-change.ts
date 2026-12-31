// Two people with the edit page of one submission open (titantf/titan#6062).
// Every edit adds a line to the changelog, so the last line names what the
// form began with. The submission's `updatedAt` cannot: each view moves it.
import { WorkshopChangelogModel } from "@hype/db";

import { changedMeanwhile } from "../../lib/edit-version";
import type { ClientSession, ObjectId } from "./common";

/**
 * Refuses the edit when somebody changed the submission since the form was
 * opened. `seen`: the last line of the changelog then, null for none; left
 * out: always saved.
 */
export async function assertLastChange(
	workshopId: ObjectId,
	seen: string | null | undefined,
	session: ClientSession
): Promise<void> {
	if (seen === undefined) {
		return;
	}
	const last = await WorkshopChangelogModel.findOne({ workshopId }, { _id: 1 })
		// The order of the page's changelog (./submission-queries), last first.
		.sort("-createdAt -_id")
		.session(session)
		.lean();
	if ((last ? String(last._id) : null) !== seen) {
		throw changedMeanwhile("submission");
	}
}
