// GET /workshop/submissions/:id/mission-copy (titantf/titan#1531): the file of
// a mission, for a player who opens a copy of it in the Mission Maker.
import {
	WORKSHOP_MISSION_ERROR_CODES,
	type WorkshopMissionCopy,
} from "@hype/contracts/workshop";
import { WorkshopSubmissionModel } from "@hype/db";

import { type Actor, notFoundError, WorkshopError } from "./common";
import { missionOf } from "./mission-rules";
import { findVisibleSubmission } from "./submission-queries";

export async function missionCopy(
	actor: Actor,
	id: string
): Promise<WorkshopMissionCopy> {
	const mission = missionOf(await findVisibleSubmission(id, actor));
	if (!mission) {
		throw notFoundError("Mission");
	}
	if (!mission.allowCopy) {
		throw new WorkshopError(
			403,
			WORKSHOP_MISSION_ERROR_CODES.copyNotAllowed,
			"The maker does not allow copies of this mission"
		);
	}
	const row = await WorkshopSubmissionModel.findById(id)
		.select("+mission.popfile")
		.lean();
	const pop = row ? missionOf(row)?.popfile : undefined;
	if (!pop) {
		throw notFoundError("Mission");
	}
	return { map: mission.map, name: mission.name, pop };
}
