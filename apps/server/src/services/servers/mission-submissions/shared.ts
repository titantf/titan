// What the mission submission routines share (titantf/titan#1490): the Workshop
// submission that holds the mission, how its maker sees it, and the errors.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	type MissionSubmission,
	type MissionSubmissionResult,
} from "@hype/contracts/mission-submissions";
import { missionKey } from "@hype/contracts/staff-mission-pools";
import {
	type mongoose,
	ServerMissionModel,
	type StoredWorkshopMission,
	WorkshopSubmissionModel,
} from "@hype/db";

import { HttpError, notFound } from "../../../lib/errors";
import { deletedFilter } from "../../workshop/common";
import { openWorkshopReview } from "../../workshop-reviews/store";
import { missionNow } from "../map-pools/renames";
import { SHIPPED_MISSIONS } from "../mission-pools/lookup";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** The fields of the Workshop submission that this flow reads. */
interface SubmissionFields {
	_id: Id;
	deleted?: boolean | null;
	description: string;
	/** What staff wrote. */
	remarks: string;
	result: MissionSubmissionResult;
	tags: string[];
	thumbnail: string;
	title: string;
	userId: Id;
}
/** A submission as it is stored, with the mission it holds. */
export interface StoredSubmission extends SubmissionFields {
	mission: StoredWorkshopMission;
}
/** The same in one piece, without the file. */
export interface SubmissionRow
	extends SubmissionFields,
		Omit<StoredWorkshopMission, "popfile"> {}
export interface SubmissionWithFile extends SubmissionRow {
	popfile: string;
}

/** For reads that need the file; no other read has it. */
export const WITH_FILE = "+mission.popfile";

/** Submissions of the Mission Maker that staff did not delete. */
export const sentMissions = () => ({
	...deletedFilter(false),
	"mission.missionId": { $exists: true },
});

const fieldsOf = (doc: StoredSubmission): SubmissionFields => ({
	_id: doc._id,
	deleted: doc.deleted,
	description: doc.description,
	remarks: doc.remarks,
	result: doc.result,
	tags: doc.tags,
	thumbnail: doc.thumbnail,
	title: doc.title,
	userId: doc.userId,
});

/** Never with the file, also when the read brought it. */
export function toRow(doc: StoredSubmission): SubmissionRow {
	const { popfile: _file, ...mission } = doc.mission;
	return { ...mission, ...fieldsOf(doc) };
}

/** From a read with `WITH_FILE`. */
export const toRowWithFile = (doc: StoredSubmission): SubmissionWithFile => ({
	...toRow(doc),
	popfile: doc.mission.popfile ?? "",
});

/** Its staff note: only a decision against it has one for the maker. */
const reasonOf = ({ remarks, result }: SubmissionRow): string | null =>
	(result === "changes" || result === "closed_mod") && remarks ? remarks : null;

export const toSubmission = (row: SubmissionRow): MissionSubmission => ({
	allowCopy: row.allowCopy,
	approvedVersion: row.approvedVersion ?? null,
	checks: row.checks.map(({ level, message }) => ({ level, message })),
	decidedAt: row.decidedAt?.toISOString() ?? null,
	id: String(row._id),
	map: row.map,
	missionName: row.missionName,
	name: row.name,
	needsRafmod: row.needsRafmod,
	reason: reasonOf(row),
	result: row.result,
	submittedAt: row.submittedAt.toISOString(),
	thumbnail: row.thumbnail,
	tier: row.tier,
	title: row.title,
	version: row.version,
	waves: row.waveCount,
});

/** The servers staff tested it on, each one time. */
export const testServers = ({ tests }: SubmissionRow): string[] => [
	...new Set((tests ?? []).map(({ serverId }) => String(serverId))),
];

export const submissionGone = () => notFound("Mission submission not found");

export const nameTaken = (missionName: string) =>
	new HttpError(
		409,
		CODES.nameTaken,
		`There is already another mission named ${missionName}. Give this one another name.`
	);

/** The errors of the routes, for their documentation. */
export const NEEDS_FIXES = {
	code: CODES.needsFixes,
	description: "The checks found errors; `details.checks` lists them",
	status: 422,
};
export const ALREADY_WAITING = {
	code: CODES.alreadyWaiting,
	description: "The mission waits for staff already",
	status: 409,
};
export const TOO_MANY_OPEN = {
	code: CODES.tooManyOpen,
	description: "The player has too many missions in review",
	status: 409,
};
export const ALREADY_DECIDED = {
	code: CODES.alreadyDecided,
	description: "The submission does not wait for a decision",
	status: 409,
};
export const SUBMISSION_CHANGED = {
	code: CODES.changed,
	description: "The maker sent a newer version than `version`",
	status: 409,
};
export const PLAYS_ELSEWHERE = {
	code: CODES.playsElsewhere,
	description: "The test would replace the version other servers play",
	status: 409,
};
export const NOT_ENOUGH_GEMS = {
	code: "NOT_ENOUGH_GEMS",
	description: "The Workshop takes submissions from players with 10 gems",
	status: 403,
};
export { MISSION_NAME_TAKEN } from "../mission-pools/shared";

const SHIPPED = new Set(SHIPPED_MISSIONS.map(({ name }) => missionKey(name)));

/**
 * Whether another mission has this file name: one that ships with the servers,
 * somebody else's, or another one of the same maker. The mission pools replace
 * the file of a maker's mission by name, so the last case is only seen here.
 */
export async function isNameTaken(
	mission: Pick<SubmissionRow, "missionId" | "missionName" | "userId">,
	session?: Session
): Promise<boolean> {
	if (SHIPPED.has(missionKey(missionNow(mission.missionName)))) {
		return true;
	}
	const stored = await ServerMissionModel.findOne({ name: mission.missionName })
		.collation({ locale: "en", strength: 2 })
		.select("makerId source submissionId")
		.session(session ?? null)
		.lean<{ makerId: Id | null; source: string; submissionId: Id | null }>();
	if (!stored) {
		return false;
	}
	if (
		stored.source !== "maker" ||
		String(stored.makerId) !== String(mission.userId)
	) {
		return true;
	}
	const from = await WorkshopSubmissionModel.findById(stored.submissionId)
		.select("mission.missionId")
		.session(session ?? null)
		.lean<{ mission?: { missionId: Id } }>();
	return (
		from?.mission !== undefined &&
		String(from.mission.missionId) !== String(mission.missionId)
	);
}

/**
 * The file name of a mission's next version. Servers, records and star chests
 * know a mission by it, so it stays when the maker changes the title. Another
 * map makes it another mission.
 */
export async function nextFileName(
	submissionId: Id | undefined,
	{ map, missionName }: Pick<SubmissionRow, "map" | "missionName">
): Promise<string> {
	if (!submissionId) {
		return missionName;
	}
	const stored = await ServerMissionModel.findOne({
		map,
		source: "maker",
		submissionId,
	})
		.sort({ _id: -1 })
		.select("name")
		.lean<{ name: string }>();
	return stored?.name ?? missionName;
}

/** Puts a waiting mission to the staff vote; its id, also when one runs. */
export const openMissionReview = (
	row: Pick<SubmissionRow, "_id" | "title" | "userId">,
	now: Date,
	session: Session
): Promise<string> =>
	openWorkshopReview(
		{
			creatorId: row.userId,
			kind: "mission",
			subjectId: row._id,
			title: row.title,
		},
		now,
		session
	);
