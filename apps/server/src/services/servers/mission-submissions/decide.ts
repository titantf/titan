// Mission submissions, the staff side (titantf/titan#1490). A staff vote
// accepts or declines a mission (#1824, ../../workshop-reviews/vote.ts):
// "accept" saves the frozen file to the mission pools an admin picked
// (../mission-pools/add), "decline" closes it, both in the vote's transaction.
// One staff member may test it on one server or ask its maker for changes,
// never its maker. Each names the version staff looked at, so a newer one that
// nobody read is never accepted. An accepted mission earns its maker the same
// tickets as any other submission.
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
import {
	type MissionTarget,
	missionKey,
} from "@hype/contracts/staff-mission-pools";
import { mongoose, WorkshopSubmissionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../../lib/errors";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import { assertServersWithinScope } from "../../admin/server-scope";
import { notify } from "../../core/notifications";
import { shareThings } from "../../social/moment-events-site";
import type { Actor } from "../../workshop/common";
import {
	grantWorkshopTickets,
	reverseWorkshopTickets,
} from "../../workshop/submission-tickets";
import {
	changeWorkshopReview,
	voidWorkshopReview,
} from "../../workshop-reviews/store";
import { addMissionToPools } from "../mission-pools/add";
import { clearMissionTests, endMissionTest } from "../mission-pools/end-test";
import { missionSubmissionDetail } from "./admin";
import { assertStillSafe } from "./prepare";
import {
	isNameTaken,
	nameTaken,
	openMissionReview,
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
	{ id, version }: { id: string; version?: number },
	update: mongoose.UpdateQuery<StoredSubmission>,
	session: Session
): Promise<SubmissionWithFile> {
	const doc = await WorkshopSubmissionModel.findOneAndUpdate(
		{
			...sentMissions(),
			_id: id,
			...(version === undefined ? {} : { "mission.version": version }),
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

/** Its test server stops playing it; an approved version of it plays on. */
const endTest = (
	staff: StaffActor,
	row: SubmissionWithFile,
	why: string,
	session: Session
) =>
	endMissionTest(
		{
			log: (text, s) => logStaffAction(staff, text, { session: s }),
			submissionId: String(row._id),
			why,
		},
		session
	);

/** It has the file name of its approved version, and so the same file. */
const isNamedAsApproved = (row: SubmissionWithFile) =>
	Boolean(row.approvedName) &&
	missionKey(row.approvedName ?? "") === missionKey(row.missionName);

/** What the staff vote on a mission is about. */
export interface MissionProposal {
	targets: MissionTarget[];
	tier: MissionTier;
	version: number;
}

interface PoolInput extends MissionProposal {
	id: string;
}

/** Saves the frozen mission to the pools of these targets. */
async function saveToPools(
	staff: StaffActor,
	row: SubmissionWithFile,
	{ targets, tier }: Pick<PoolInput, "targets" | "tier">,
	session: Session,
	{
		inScope = true,
		replaces,
	}: {
		/** False when an admin was checked against these servers before. */
		inScope?: boolean;
		/** Approved: it takes the place of the version that plays now. */
		replaces: boolean;
	}
) {
	assertStillSafe(row.popfile, row.map);
	if (await isNameTaken(row, session)) {
		throw nameTaken(row.missionName);
	}
	return await addMissionToPools(
		{
			log: (text, s) => logStaffAction(staff, text, { session: s }),
			mayChange: inScope
				? (serverIds) => assertServersWithinScope(staff, serverIds)
				: undefined,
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
			replaces,
			targets,
		},
		session
	);
}

/** Nobody on staff decides on a mission they made. */
function assertNotMaker(
	staff: StaffActor,
	row: Pick<SubmissionWithFile, "userId">
): void {
	if (String(row.userId) === String(staff.id)) {
		throw new HttpError(
			403,
			CODES.ownMission,
			"You made this mission, so other staff decide on it"
		);
	}
}

/** Ends the trial save below, so nothing of it is kept. */
class TrialDone extends Error {}

/** Throws what saving it to these pools would throw, and saves nothing. */
async function assertFitsPools(
	staff: StaffActor,
	row: SubmissionWithFile,
	input: PoolInput
): Promise<void> {
	try {
		await withTransaction(async (session) => {
			await saveToPools(staff, row, input, session, { replaces: true });
			throw new TrialDone();
		});
	} catch (error) {
		if (!(error instanceof TrialDone)) {
			throw error;
		}
	}
}

/**
 * Sets where the mission plays, and as what, when the staff vote accepts it.
 * Checked as if it was saved now, within the servers this admin may change.
 * Clears the votes given so far.
 */
export async function proposeMission(
	staff: StaffActor,
	{ id, targets, tier, version }: PoolInput
): Promise<{ reviewId: string }> {
	const doc = await WorkshopSubmissionModel.findOne({
		...sentMissions(),
		_id: id,
		"mission.version": version,
		result: "pending",
	})
		.select(WITH_FILE)
		.lean<StoredSubmission>();
	if (!doc) {
		throw await notWaiting(id);
	}
	const row = toRowWithFile(doc);
	assertNotMaker(staff, row);
	await assertFitsPools(staff, row, { id, targets, tier, version });
	return await withTransaction(async (session) => {
		// Refuses when it was decided, or sent in again, since it was read.
		await change({ id, version }, { $set: { remarks: "" } }, session);
		const now = new Date();
		const reviewId = await openMissionReview(row, now, session);
		const proposal: MissionProposal = { targets, tier, version };
		await changeWorkshopReview(
			id,
			{
				by: staff.id,
				note: `${staff.name} changed where it plays or its difficulty.`,
				proposal,
			},
			now,
			session
		);
		await logStaffAction(
			staff,
			`set where ${inLog(row)} plays when staff accept it (staff vote ${reviewId})`,
			{ session }
		);
		return { reviewId };
	});
}

/**
 * The staff vote accepted it, in the vote's transaction: saves it to the
 * pools of its targets. `staff` cast the deciding vote; the servers were
 * checked against the admin who picked them.
 */
export async function acceptMission(
	staff: StaffActor,
	input: PoolInput,
	session: Session
): Promise<void> {
	await clearMissionTests(
		{
			log: (text, s) => logStaffAction(staff, text, { session: s }),
			submissionId: input.id,
			targets: input.targets,
		},
		session
	);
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
	await saveToPools(staff, row, input, session, {
		inScope: false,
		replaces: true,
	});
	const tickets = await grantWorkshopTickets(inWorkshop(staff), row, session);
	const about = { id: input.id, name: row.title };
	await shareThings("workshop_accepted", row.userId, [about], { session });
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
}

/**
 * Saves the mission to the pool of one server; it goes on waiting. Servers
 * share one file of a mission, so a new version is refused while others play
 * an earlier one: they would play what nobody approved. It is refused over an
 * approved version too, which no decline could bring back.
 */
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
		assertNotMaker(staff, row);
		const result = await saveToPools(
			staff,
			row,
			{ targets, tier: tier ?? row.tier },
			session,
			{ replaces: false }
		);
		if (
			result.newFile &&
			(isNamedAsApproved(row) ||
				result.serverIds.some((other) => other !== serverId))
		) {
			throw new HttpError(
				409,
				CODES.playsElsewhere,
				"Staff approved an earlier version of this mission, or other servers play one, and a test would replace it. Test it on your own computer, or let the staff vote decide."
			);
		}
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
		assertNotMaker(staff, row);
		await voidWorkshopReview(
			id,
			`${staff.name} asked the maker for changes.`,
			new Date(),
			session,
			staff
		);
		await endTest(staff, row, "staff asked for changes", session);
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

/**
 * The staff vote declined it, in the vote's transaction; the maker may send
 * in a new version. `reason` is what the voters wrote.
 */
export async function declineMission(
	staff: StaffActor,
	{ id, reason }: { id: string; reason: string },
	session: Session
): Promise<void> {
	const row = await change(
		{ id },
		{ $set: { ...decided(staff), remarks: reason, result: "closed_mod" } },
		session
	);
	// Of an earlier version that was approved, as when a mod closes it.
	await reverseWorkshopTickets(inWorkshop(staff), row, reason, session);
	await endTest(staff, row, "staff declined it", session);
	await tellMaker(
		row,
		{
			href: workshopMissionHref(id),
			message: `Your mission ${row.title} was declined by a staff vote. ${reason}`,
			title: "Mission declined",
			type: "mission.submission_declined",
		},
		session
	);
}
