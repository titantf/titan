// A player's side of mission submissions (titantf/titan#1490): send a saved
// mission in, see how it stands, take it back. It becomes a Workshop submission
// of type "Mission" with a frozen copy of the mission; a saved mission keeps
// that one submission for ever, with its votes and comments. Staff decide in
// ./decide.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	MISSION_ENTRY_LIMITS as LIMITS,
	MISSION_SUBMISSIONS_OPEN_MAX,
	type MissionCheck,
	type MissionEntry,
	type MissionSubmission,
	type MissionSubmissionState,
	type MissionSubmitBody,
} from "@hype/contracts/mission-submissions";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import type { MissionCreation } from "@hype/contracts/tf2-creations/mission";
import {
	CheatCodeLockModel,
	type mongoose,
	ProfileModel,
	WorkshopChangelogModel,
	WorkshopImageModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { forbidden, HttpError, notFound } from "../../../lib/errors";
import { cleanText } from "../../../lib/sanitize";
import { missionService } from "../../tf2/creations/kinds";
import { normalizeTags } from "../../workshop/common";
import { SUBMISSION_GEMS_REQUIRED } from "../../workshop/submission-rules";
import { voidWorkshopReview } from "../../workshop-reviews/store";
import { endMissionTest } from "../mission-pools/end-test";
import { alertNewMission } from "./alert";
import { checkSaved, type FrozenMission, freezeMission } from "./prepare";
import {
	isNameTaken,
	NOT_ENOUGH_GEMS,
	nameTaken,
	nextFileName,
	openMissionReview,
	type StoredSubmission,
	type SubmissionRow,
	sentMissions,
	toRow,
	toSubmission,
} from "./shared";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Who sends it in. */
export interface MissionMaker {
	id: string;
	steamId: string | null;
}

const REMOVED =
	"Staff removed this mission from the Workshop. It cannot be sent in again.";

const alreadyWaiting = () =>
	new HttpError(
		409,
		CODES.alreadyWaiting,
		"This mission waits for staff already"
	);

/** The one submission of a saved mission, also when staff deleted it. */
async function submissionOf(missionId: Id): Promise<SubmissionRow | null> {
	const doc = await WorkshopSubmissionModel.findOne({
		"mission.missionId": missionId,
	}).lean<StoredSubmission>();
	return doc ? toRow(doc) : null;
}

/** The maker's texts as they are stored. */
function cleanEntry(body: MissionSubmitBody): MissionEntry {
	const title = cleanText(body.title, LIMITS.title);
	if (!title) {
		throw new HttpError(422, "MISSING_FIELDS", "Give it a title");
	}
	return {
		allowCopy: body.allowCopy,
		description: cleanText(body.description, LIMITS.description),
		screenshots: body.screenshots.map((shot) => ({
			description: cleanText(shot.description, LIMITS.screenshotDescription),
			title: cleanText(shot.title, LIMITS.screenshotTitle),
			url: shot.url,
		})),
		tags: normalizeTags(body.tags),
		thumbnail: body.thumbnail,
		tier: body.tier,
		title,
	};
}

/** The Workshop's rule for a first submission; nothing is charged. */
async function assertEnoughGems(userId: Id): Promise<void> {
	const profile = await ProfileModel.findOne({ userId }, { gems: 1 }).lean();
	if ((profile?.gems ?? 0) < SUBMISSION_GEMS_REQUIRED) {
		throw new HttpError(
			403,
			NOT_ENOUGH_GEMS.code,
			`You need ${SUBMISSION_GEMS_REQUIRED} gems to submit a mission`
		);
	}
}

interface Sending {
	entry: MissionEntry;
	frozen: FrozenMission;
	maker: MissionMaker;
	missionId: Id;
	note: string;
	now: Date;
	slug: string;
	userId: Id;
}

/**
 * Refuses one more mission in review; the one being sent does not count. Two
 * sends of one maker write the same lock row first, so one of them retries
 * (WriteConflict) and counts the other's mission.
 */
async function assertRoom(
	{ missionId, userId }: Sending,
	session: Session
): Promise<void> {
	await CheatCodeLockModel.updateOne(
		{ key: `missions-in-review:${String(userId)}` },
		{ $inc: { n: 1 } },
		{ session, upsert: true }
	);
	const others = await WorkshopSubmissionModel.countDocuments(
		{
			...sentMissions(),
			"mission.missionId": { $exists: true, $ne: missionId },
			result: { $in: ["pending", "changes"] },
			userId,
		},
		{ session }
	);
	if (others >= MISSION_SUBMISSIONS_OPEN_MAX) {
		throw new HttpError(
			409,
			CODES.tooManyOpen,
			`You can have ${MISSION_SUBMISSIONS_OPEN_MAX} missions in review at a time. Wait for one to be decided, or take one back.`
		);
	}
}

/** The Workshop fields a new version replaces. */
const workshopFields = ({ entry }: Sending) => ({
	description: entry.description,
	missionTypes: [MISSION_TIER_LABELS[entry.tier]],
	result: "pending" as const,
	tags: entry.tags,
	thumbnail: entry.thumbnail,
	title: entry.title,
});

/** The fields of `mission` a new version replaces. */
const missionFields = ({ entry, frozen, now, slug }: Sending) => ({
	...frozen,
	allowCopy: entry.allowCopy,
	slug,
	submittedAt: now,
	tier: entry.tier,
});

/** Its pictures and a line in its change log. */
async function saveAround(
	{ entry, maker, userId }: Sending,
	workshopId: Id,
	line: { description: string; title: string },
	session: Session
): Promise<void> {
	await WorkshopImageModel.deleteMany({ workshopId }, { session });
	if (entry.screenshots.length > 0) {
		await WorkshopImageModel.insertMany(
			entry.screenshots.map((shot, position) => ({
				...shot,
				position,
				workshopId,
			})),
			{ session }
		);
	}
	await WorkshopChangelogModel.create(
		[{ ...line, steamId: maker.steamId ?? undefined, userId, workshopId }],
		{ session }
	);
}

async function sendNew(sending: Sending): Promise<SubmissionRow> {
	const { maker, missionId, userId } = sending;
	try {
		return await withTransaction(async (session) => {
			await assertRoom(sending, session);
			const [doc] = await WorkshopSubmissionModel.create(
				[
					{
						...workshopFields(sending),
						author: true,
						mission: {
							...missionFields(sending),
							missionId,
							tests: [],
							version: 1,
						},
						steamId: maker.steamId ?? undefined,
						type: "Mission",
						userId,
					},
				],
				{ session }
			);
			if (!doc) {
				throw new Error("insert failed");
			}
			await saveAround(
				sending,
				doc._id,
				{
					description: "This is the beginning of the workshop submission.",
					title: "Submission Created",
				},
				session
			);
			const row = toRow(doc.toObject() as unknown as StoredSubmission);
			await openMissionReview(row, sending.now, session);
			return row;
		});
	} catch (error) {
		// Sent in twice at once: the unique index lets one through.
		throw isDuplicateKeyError(error) ? alreadyWaiting() : error;
	}
}

/** The next version, over one that does not wait for staff. */
async function sendAgain(
	before: SubmissionRow,
	sending: Sending
): Promise<SubmissionRow> {
	const mission = Object.fromEntries(
		Object.entries(missionFields(sending)).map(([field, value]) => [
			`mission.${field}`,
			value,
		])
	);
	// The approved version plays on under its name while staff test this one.
	const approved =
		before.approvedVersion === before.version
			? { "mission.approvedName": before.missionName }
			: {};
	return await withTransaction(async (session) => {
		await assertRoom(sending, session);
		const doc = await WorkshopSubmissionModel.findOneAndUpdate(
			{
				...sentMissions(),
				_id: before._id,
				"mission.version": before.version,
				result: { $ne: "pending" },
			},
			{
				$inc: { "mission.version": 1 },
				$set: {
					...workshopFields(sending),
					...mission,
					...approved,
					remarks: "",
				},
				$unset: { "mission.decidedAt": 1, "mission.decidedById": 1 },
			},
			{ returnDocument: "after", session }
		).lean<StoredSubmission>();
		if (!doc) {
			throw alreadyWaiting();
		}
		const row = toRow(doc);
		await saveAround(
			sending,
			row._id,
			{ description: sending.note, title: `Version ${row.version}` },
			session
		);
		await openMissionReview(row, sending.now, session);
		return row;
	});
}

/**
 * Sends the saved mission in: a new Workshop submission, or the next version of
 * the one it has. The maker only (403, or 404 when private).
 */
export async function submitMission(
	slug: string,
	maker: MissionMaker,
	body: MissionSubmitBody,
	now = new Date()
): Promise<MissionSubmission> {
	const record = await missionService().loadOwned(slug, maker.id);
	const before = await submissionOf(record._id);
	if (before?.deleted) {
		throw forbidden(REMOVED);
	}
	if (before?.result === "pending") {
		throw alreadyWaiting();
	}
	const entry = cleanEntry(body);
	if (!before) {
		await assertEnoughGems(record.userId);
	}
	const frozen = freezeMission(
		record.name,
		record.payload as MissionCreation["Payload"]
	);
	const missionName = await nextFileName(before?._id, frozen);
	if (
		await isNameTaken({
			missionId: record._id,
			missionName,
			userId: record.userId,
		})
	) {
		throw nameTaken(missionName);
	}
	const sending: Sending = {
		entry,
		frozen: { ...frozen, missionName },
		maker,
		missionId: record._id,
		note: cleanText(body.note ?? "", LIMITS.note),
		now,
		slug,
		userId: record.userId,
	};
	const row = before
		? await sendAgain(before, sending)
		: await sendNew(sending);
	const submission = toSubmission(row);
	await alertNewMission(submission, maker.id);
	return submission;
}

/** What the maker filled in last. */
async function entryOf(row: SubmissionRow): Promise<MissionEntry> {
	const shots = await WorkshopImageModel.find({ workshopId: row._id })
		.sort({ position: 1, _id: 1 })
		.select("description title url")
		.lean();
	return {
		allowCopy: row.allowCopy,
		description: row.description,
		screenshots: shots.map(({ description, title, url }) => ({
			description,
			title,
			url,
		})),
		tags: row.tags,
		thumbnail: row.thumbnail,
		tier: row.tier,
		title: row.title,
	};
}

/** How the maker's mission stands, and what the checks say about it now. */
export async function mySubmission(
	slug: string,
	userId: string
): Promise<MissionSubmissionState> {
	const record = await missionService().loadOwned(slug, userId);
	const row = await submissionOf(record._id);
	const error = (message: string): MissionCheck => ({
		level: "error",
		message,
	});
	if (row?.deleted) {
		return { checks: [error(REMOVED)], entry: null, submission: null };
	}
	const { checks, frozen } = checkSaved(
		record.name,
		record.payload as MissionCreation["Payload"]
	);
	const missionName = frozen && (await nextFileName(row?._id, frozen));
	if (
		missionName &&
		(await isNameTaken({
			missionId: record._id,
			missionName,
			userId: record.userId,
		}))
	) {
		checks.unshift(error(nameTaken(missionName).message));
	}
	return {
		checks,
		entry: row ? await entryOf(row) : null,
		submission: row ? toSubmission(row) : null,
	};
}

/** Takes the maker's mission out of review; 404 when it is not in review. */
export async function withdrawSubmission(
	slug: string,
	userId: string
): Promise<void> {
	const record = await missionService().loadOwned(slug, userId);
	await withTransaction(async (session) => {
		const doc = await WorkshopSubmissionModel.findOneAndUpdate(
			{
				...sentMissions(),
				"mission.missionId": record._id,
				result: { $in: ["pending", "changes"] },
			},
			{ $set: { remarks: "", result: "closed" } },
			{ session }
		).lean<StoredSubmission>();
		if (!doc) {
			throw notFound("This mission is not in review");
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
	});
}
