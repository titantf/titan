// A saved mission as it goes to review (titantf/titan#1490): read from what
// the server stores, checked, and written out again by the server. Nothing the
// player's browser says about the file is used.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	type MissionCheck,
	type MissionNeedsFixes,
	type MissionWaveSummary,
} from "@hype/contracts/mission-submissions";
import { MAP_SPAWNS } from "@hype/contracts/mvm/map-spawns";
import { type Mission, popFileName } from "@hype/contracts/mvm/mission";
import {
	checkMission,
	summarizeWave,
	usesNonStockKeys,
} from "@hype/contracts/mvm/mission-checks";
import {
	missionSafetyChecks,
	stockBase,
} from "@hype/contracts/mvm/mission-safety";
import { namesOn, spawnPointChecks } from "@hype/contracts/mvm/place-checks";
import { exportPop } from "@hype/contracts/mvm/pop-export";
import { importPop } from "@hype/contracts/mvm/pop-import";
import { isPoolMap } from "@hype/contracts/staff-map-pools";
import { newMissionProblem } from "@hype/contracts/staff-mission-pools";
import { mapOfMission } from "@hype/contracts/staff-mission-uploads";
import type { MissionCreation } from "@hype/contracts/tf2-creations/mission";

import { HttpError } from "../../../lib/errors";

const POP_SUFFIX = /\.pop$/;
/** Checks answered or stored at once, and the longest message of one. */
const CHECKS_MAX = 100;
const MESSAGE_MAX = 500;

/** The copy that staff review and the mission pools get. */
export interface FrozenMission {
	/** Warnings for staff. */
	checks: MissionCheck[];
	/** Credits of all waves together. */
	credits: number;
	map: string;
	/** The popfile without `.pop`. */
	missionName: string;
	name: string;
	needsRafmod: boolean;
	popfile: string;
	waveCount: number;
	waveList: MissionWaveSummary[];
}

/** What the checks say about a saved mission; `frozen` when it may go in. */
export interface SavedCheck {
	/** Errors first. */
	checks: MissionCheck[];
	frozen: FrozenMission | null;
}

const isError = ({ level }: MissionCheck) => level === "error";
const error = (message: string): MissionCheck => ({ level: "error", message });

const plain = (checks: readonly MissionCheck[]): MissionCheck[] =>
	checks.slice(0, CHECKS_MAX).map(({ level, message }) => ({
		level,
		message: message.slice(0, MESSAGE_MAX),
	}));

function needsFixes(
	checks: readonly MissionCheck[],
	message = "Fix these before you send the mission in"
): HttpError {
	const details: MissionNeedsFixes = { checks: plain(checks) };
	return new HttpError(422, CODES.needsFixes, message, details);
}

const refused = (checks: readonly MissionCheck[]): SavedCheck => ({
	checks: plain([
		...checks.filter(isError),
		...checks.filter((check) => !isError(check)),
	]),
	frozen: null,
});

/** What is wrong with the map or the file name, in words for the maker. */
function nameProblem(map: string, missionName: string): string | null {
	if (!(isPoolMap(map) && map.toLowerCase().startsWith("mvm_"))) {
		return `"${map}" is not a Mann vs. Machine map`;
	}
	if (!isPoolMap(missionName)) {
		return `The file name ${missionName}.pop is too long. Give the mission a shorter name.`;
	}
	// The servers take the longest map name a file starts with (#4964).
	const taken = mapOfMission(missionName, [map, ...Object.keys(MAP_SPAWNS)]);
	return taken && taken.toLowerCase() !== map.toLowerCase()
		? `The servers would take ${missionName}.pop for a mission of ${taken}. Give the mission another name.`
		: null;
}

/** Checks a saved mission, and freezes it when no check finds an error. */
export function checkSaved(
	name: string,
	saved: MissionCreation["Payload"]
): SavedCheck {
	const { map } = saved;
	const read = importPop(saved.pop, { map });
	if (!read.ok) {
		return refused([error(read.error)]);
	}
	const mission: Mission = { ...read.mission, map, name };
	// First what may not reach a server: it also stops a mission too big for the
	// other checks.
	const unsafe = missionSafetyChecks(mission);
	if (unsafe.length > 0) {
		return refused(unsafe);
	}
	mission.bases = mission.bases.flatMap((base) => stockBase(base) ?? []);
	mission.needsRafmod ||= saved.needsRafmod || usesNonStockKeys(mission);
	const checks = [
		...checkMission(mission),
		...spawnPointChecks(mission, namesOn(map, MAP_SPAWNS)),
	];
	if (checks.some(isError)) {
		return refused(checks);
	}
	const missionName = popFileName(mission).replace(POP_SUFFIX, "");
	const wrongName = nameProblem(map, missionName);
	if (wrongName) {
		return refused([error(wrongName), ...checks]);
	}
	const waveList = mission.waves.map(summarizeWave);
	const frozen: FrozenMission = {
		checks: plain(checks),
		credits: waveList.reduce((sum, wave) => sum + wave.credits, 0),
		map,
		missionName,
		name,
		needsRafmod: mission.needsRafmod,
		// Staff and players read this copy: the maker's own comments stay private.
		popfile: exportPop(mission, { comments: false }),
		waveCount: waveList.length,
		waveList,
	};
	// The pools refuse a file they cannot store: say so now, not at approval.
	const problem = newMissionProblem({
		label: name,
		makerId: null,
		map,
		name: missionName,
		needsRafmod: frozen.needsRafmod,
		popfile: frozen.popfile,
		source: "maker",
		submissionId: null,
		tier: "other",
		waves: frozen.waveCount,
	});
	return problem
		? refused([error(problem), ...checks])
		: { checks: frozen.checks, frozen };
}

/** The frozen copy of a saved mission; 422 with the list of errors. */
export function freezeMission(
	name: string,
	saved: MissionCreation["Payload"]
): FrozenMission {
	const { checks, frozen } = checkSaved(name, saved);
	if (!frozen) {
		throw needsFixes(checks.filter(isError));
	}
	return frozen;
}

/** Refuses a frozen file that no longer passes the safety rules of today. */
export function assertStillSafe(popfile: string, map: string): void {
	const read = importPop(popfile, { map });
	const checks: MissionCheck[] = read.ok
		? missionSafetyChecks(read.mission)
		: [error(read.error)];
	if (checks.length > 0) {
		throw needsFixes(
			checks,
			"This mission no longer passes the checks. Ask the maker to send it in again."
		);
	}
}
