// A mission file staff upload for a map the servers already have
// (titantf/titan#690). The name and the text get the checks of a mission that
// comes with a new map (../map-adds), then those of a mission a player sends
// in (../mission-submissions/prepare), and it goes into the mission pools by
// the same step as both (./add). The file is stored as it was uploaded.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	type MissionCheck,
	type MissionNeedsFixes,
} from "@hype/contracts/mission-submissions";
import { checkMission } from "@hype/contracts/mvm/mission-checks";
import { missionSafetyChecks } from "@hype/contracts/mvm/mission-safety";
import { importPop } from "@hype/contracts/mvm/pop-import";
import type { NewServerMission } from "@hype/contracts/staff-mission-pools";
import {
	type MissionUploadBody,
	type MissionUploadResult,
	missionMaps,
	planMissionFile,
} from "@hype/contracts/staff-mission-uploads";
import { ServerMissionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, HttpError } from "../../../lib/errors";
import { popProblem } from "../map-adds/check";
import { missionOf } from "../map-adds/mission";
import { poolCatalog } from "../map-pools/pool-catalog";
import type { LogSave, MayChange } from "../templates/shared";
import { addMissionToPools } from "./add";
import { MISSION_NAME_TAKEN } from "./shared";

export const MISSION_NEEDS_FIXES = {
	code: CODES.needsFixes,
	description:
		"The game servers cannot play this mission; `details.checks` says why",
	status: 422,
};

/** Checks answered at once, and the longest message of one. */
const CHECKS_MAX = 100;
const MESSAGE_MAX = 500;

function needsFixes(name: string, checks: readonly MissionCheck[]): HttpError {
	const details: MissionNeedsFixes = {
		checks: checks.slice(0, CHECKS_MAX).map(({ level, message }) => ({
			level,
			message: message.slice(0, MESSAGE_MAX),
		})),
	};
	return new HttpError(
		422,
		CODES.needsFixes,
		`${name} cannot go on the servers as it is. Fix the file, then upload it again.`,
		details
	);
}

/** The mission as the pools take it, or an answer that says what is wrong. */
export function checkedMission(
	map: string,
	name: string,
	text: string
): NewServerMission {
	const file = `${name}.pop`;
	const problem = popProblem(text);
	if (problem) {
		throw badRequest(`${file} ${problem}.`);
	}
	const read = importPop(text, { map });
	if (!read.ok) {
		throw badRequest(`${file} cannot be read. ${read.error}`);
	}
	const mission = { ...read.mission, map, name };
	// First what may not reach a server: it also stops a mission too big for
	// the other checks.
	const unsafe = missionSafetyChecks(mission);
	if (unsafe.length > 0) {
		throw needsFixes(file, unsafe);
	}
	const errors = checkMission(mission).filter(({ level }) => level === "error");
	if (errors.length > 0) {
		throw needsFixes(file, errors);
	}
	return missionOf(map, name, text);
}

/** Checks the file, stores the mission and switches it on in the pools. */
export async function uploadMission(
	{ file, targets, text }: MissionUploadBody,
	log: LogSave,
	mayChange?: MayChange
): Promise<MissionUploadResult> {
	const plan = planMissionFile(
		{ name: file, size: Buffer.byteLength(text) },
		missionMaps(await poolCatalog())
	);
	if (plan.problem !== null) {
		throw badRequest(`${plan.problem}.`);
	}
	const mission = checkedMission(plan.map, plan.mission, text);
	const { added, alreadyThere } = await withTransaction(async (session) => {
		// ./add replaces the file of an earlier upload, which is right for a map
		// that is added again. Here it would swap a mission without a word.
		const old = await ServerMissionModel.exists({ name: mission.name })
			.collation({ locale: "en", strength: 2 })
			.session(session);
		if (old) {
			throw new HttpError(
				409,
				MISSION_NAME_TAKEN.code,
				`There is already a mission named ${mission.name}. Give the file another name.`
			);
		}
		const result = await addMissionToPools(
			{ log, mayChange, mission, targets },
			session
		);
		await log(
			`uploaded mission ${mission.name} for ${mission.map} (${mission.waves} waves)`,
			session
		);
		return result;
	});
	const { label, map, name, needsRafmod, tier, waves } = mission;
	return {
		added,
		alreadyThere,
		mission: { label, map, name, needsRafmod, tier, waves },
	};
}
