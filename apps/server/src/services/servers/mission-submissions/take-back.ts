// Takes a mission out of review (titantf/titan#1490): when its maker takes it
// back, and when they delete the saved mission it came from. Its Workshop page
// stays.
import { type mongoose, WorkshopSubmissionModel } from "@hype/db";

import { voidWorkshopReview } from "../../workshop-reviews/store";
import { endMissionTest } from "../mission-pools/end-test";
import { type StoredSubmission, sentMissions } from "./shared";

/** False when no review of the saved mission is open. */
export async function endMissionReview(
	missionId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<boolean> {
	const doc = await WorkshopSubmissionModel.findOneAndUpdate(
		{
			...sentMissions(),
			"mission.missionId": missionId,
			result: { $in: ["pending", "changes"] },
		},
		{ $set: { remarks: "", result: "closed" } },
		{ session }
	).lean<StoredSubmission>();
	if (!doc) {
		return false;
	}
	await endMissionTest(
		{ submissionId: String(doc._id), why: "its maker took it back" },
		session
	);
	await voidWorkshopReview(
		doc._id,
		"The maker took it back.",
		new Date(),
		session
	);
	return true;
}
