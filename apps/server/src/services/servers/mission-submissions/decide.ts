// Mission submissions, the staff decisions (titantf/titan#1490). Approve and
// test save the frozen file to mission pools (../mission-pools/add); "changes"
// sends the mission back to its maker, "decline" closes it. Each one is a staff
// log line, and a notification to the maker except for a test, all in one
// transaction. Every decision names the version staff looked at, so a newer
// one that nobody read is never approved. Approve is what accepts a mission in
// the Workshop: it earns the maker the same tickets as any other submission.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	type MissionPoolDecision,
	type MissionSubmissionDetail,
	missionMakerHref,
	workshopMissionHref,
} from "@hype/contracts/mission-submissions";
import {
	MISSION_TIER_LABELS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import type { MissionTarget } from "@hype/contracts/staff-mission-pools";
import { mongoose, WorkshopSubmissionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../../lib/errors";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import { assertServersWithinScope } from "../../admin/server-scope";
import { notify } from "../../core/notifications";
import type { Actor } from "../../workshop/common";
import {
	grantWorkshopTickets,
	reverseWorkshopTickets,
} from "../../workshop/submission-tickets";
import { addMissionToPools } from "../mission-pools/add";
import { missionSubmissionDetail } from "./admin";
import { assertStillSafe } from "./prepare";
import {
	isNameTaken,
	nameTaken,
	type StoredSubmission,
	type SubmissionWithFile,
	sentMissions,
	submissionGone,
	toRowWithFile,
	WITH_FILE,
} from "./shared";

type Session = mongoose.ClientSession;

/** Why a mission that does not wait cannot be decided. */
const DECIDED: Record<
	Exclude<StoredSubmission["result"], "pending">,
	string
> = {
	accepted: "This mission was already approved",
	changes: "The maker was asked for changes already",
	closed: "The maker took this mission back",
	closed_mod: "This mission was already declined",
};

/** Why no waiting row has this id and version. */
async function notWaiting(id: string): Promise<HttpError> {
	const row = await WorkshopSubmissionModel.findOne({
		...sentMissions(),
		_id: id,
	})
		.select("result")
		.lean<Pick<StoredSubmission, "result">>();
	if (!row) {
		return submissionGone();
	}
	if (row.result === "pending") {
		return new HttpError(
			409,
			CODES.changed,
			"The maker sent in a newer version. Load it and look again."
		);
	}
	return new HttpError(409, CODES.alreadyDecided, DECIDED[row.result]);
}

/** Changes the waiting row of this version, or says why it cannot. */
async function change(
	{ id, version }: { id: string; version: number },
	update: mongoose.UpdateQuery<StoredSubmission>,
	session: Session
): Promise<SubmissionWithFile> {
	const doc = await WorkshopSubmissionModel.findOneAndUpdate(
		{
			...sentMissions(),
			_id: id,
			"mission.version": version,
			result: "pending",
		},
		update,
		{ returnDocument: "after", session }
	)
		.select(WITH_FILE)
		.lean<StoredSubmission>();
	if (!doc) {
		throw await notWaiting(id);
	}
	return toRowWithFile(doc);
}

const decided = (staff: StaffActor) => ({
	"mission.decidedAt": new Date(),
	"mission.decidedById": new mongoose.Types.ObjectId(String(staff.id)),
});

/** Staff as the Workshop's ticket ledger names them; the routes check roles. */
const inWorkshop = (staff: StaffActor): Actor => ({
	id: String(staff.id),
	role: "mod",
	steamId: staff.steamId ?? null,
});

/** The mission, its version and its maker in a staff log line. */
const inLog = (row: SubmissionWithFile) =>
	`mission submission ${row._id} (${row.missionName}, version ${row.version}, maker ${row.userId})`;

const tellMaker = (
	row: SubmissionWithFile,
	news: { href: string; message: string; title: string; type: string },
	session: Session
) =>
	notify(
		{
			...news,
			category: "system",
			payload: { workshopId: String(row._id) },
			recipientId: row.userId,
		},
		session
	);

interface PoolInput {
	id: string;
	targets: MissionTarget[];
	tier: MissionTier;
	version: number;
}

/** Saves the frozen mission to the pools of these targets. */
async function saveToPools(
	staff: StaffActor,
	row: SubmissionWithFile,
	{ targets, tier }: Pick<PoolInput, "targets" | "tier">,
	session: Session
) {
	assertStillSafe(row.popfile, row.map);
	if (await isNameTaken(row, session)) {
		throw nameTaken(row.missionName);
	}
	return await addMissionToPools(
		{
			log: (text, s) => logStaffAction(staff, text, { session: s }),
			mayChange: (serverIds) => assertServersWithinScope(staff, serverIds),
			mission: {
				label: row.name,
				makerId: String(row.userId),
				map: row.map,
				name: row.missionName,
				needsRafmod: row.needsRafmod,
				popfile: row.popfile,
				source: "maker",
				submissionId: String(row._id),
				tier,
				waves: row.waveCount,
			},
			targets,
		},
		session
	);
}

/** Approves the mission and saves it to the pools of the targets. */
export async function approveMission(
	staff: StaffActor,
	input: PoolInput
): Promise<MissionPoolDecision> {
	const { added, alreadyThere } = await withTransaction(async (session) => {
		const row = await change(
			input,
			{
				$set: {
					...decided(staff),
					"mission.approvedVersion": input.version,
					"mission.tier": input.tier,
					missionTypes: [MISSION_TIER_LABELS[input.tier]],
					remarks: "",
					result: "accepted",
				},
			},
			session
		);
		const result = await saveToPools(staff, row, input, session);
		await logStaffAction(
			staff,
			`approved ${inLog(row)} and saved it to the mission pool`,
			{ session }
		);
		const tickets = await grantWorkshopTickets(inWorkshop(staff), row, session);
		const earned =
			tickets > 0
				? ` You earned ${tickets} ${tickets === 1 ? "ticket" : "tickets"}.`
				: "";
		await tellMaker(
			row,
			{
				href: workshopMissionHref(input.id),
				message: `Your mission ${row.title} is approved and saved to the mission pool. Servers play it from their next map change.${earned}`,
				title: "Mission approved",
				type: "mission.submission_approved",
			},
			session
		);
		return result;
	});
	const submission = await missionSubmissionDetail(input.id);
	return { added, alreadyThere, submission };
}

/** Saves the mission to the pool of one server; it goes on waiting. */
export async function testMission(
	staff: StaffActor,
	{
		id,
		serverId,
		tier,
		version,
	}: { id: string; serverId: string; tier?: MissionTier; version: number }
): Promise<MissionPoolDecision> {
	const targets: MissionTarget[] = [{ scope: "server", serverId }];
	const { added, alreadyThere } = await withTransaction(async (session) => {
		const test = { at: new Date(), serverId };
		const row = await change(
			{ id, version },
			{ $push: { "mission.tests": test } },
			session
		);
		const result = await saveToPools(
			staff,
			row,
			{ targets, tier: tier ?? row.tier },
			session
		);
		await logStaffAction(
			staff,
			`saved ${inLog(row)} to the mission pool of server ${serverId} for a test`,
			{ session }
		);
		return result;
	});
	const submission = await missionSubmissionDetail(id);
	return { added, alreadyThere, submission };
}

interface ReasonInput {
	id: string;
	reason: string;
	version: number;
}

/** Sends the mission back: the maker can send a new version of it. */
export async function askForChanges(
	staff: StaffActor,
	input: ReasonInput
): Promise<MissionSubmissionDetail> {
	const { id, reason } = input;
	await withTransaction(async (session) => {
		const row = await change(
			input,
			{ $set: { ...decided(staff), remarks: reason, result: "changes" } },
			session
		);
		await logStaffAction(
			staff,
			`asked for changes to ${inLog(row)}. Reason: ${reason}`,
			{ session }
		);
		await tellMaker(
			row,
			{
				href: missionMakerHref(row.slug),
				message: `Staff ask for changes to your mission ${row.title}: ${reason}`,
				title: "Your mission needs changes",
				type: "mission.submission_changes",
			},
			session
		);
	});
	return await missionSubmissionDetail(id);
}

/** Turns the mission down; the maker may send in a new version. */
export async function declineMission(
	staff: StaffActor,
	input: ReasonInput
): Promise<MissionSubmissionDetail> {
	const { id, reason } = input;
	await withTransaction(async (session) => {
		const row = await change(
			input,
			{ $set: { ...decided(staff), remarks: reason, result: "closed_mod" } },
			session
		);
		await logStaffAction(staff, `declined ${inLog(row)}. Reason: ${reason}`, {
			session,
		});
		// Of an earlier version that was approved, as when a mod closes it.
		await reverseWorkshopTickets(inWorkshop(staff), row, reason, session);
		await tellMaker(
			row,
			{
				href: workshopMissionHref(id),
				message: `Your mission ${row.title} was declined. Reason: ${reason}`,
				title: "Mission declined",
				type: "mission.submission_declined",
			},
			session
		);
	});
	return await missionSubmissionDetail(id);
}
