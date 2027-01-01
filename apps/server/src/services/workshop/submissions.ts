// Workshop submissions — writes (legacy external/events/src/html/workshop*.php):
// edit + changelog, rating, moderation. A new one is made in
// ./submission-create, its fields are in ./submission-fields. Reads live in
// ./submission-queries, pure rules in ./submission-rules.
import { WORKSHOP_MISSION_ERROR_CODES } from "@hype/contracts/workshop";
import {
	type ReviewResult,
	WorkshopChangelogModel,
	WorkshopImageModel,
	WorkshopPlacementModel,
	WorkshopStatModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { fieldChanges } from "../admin/log-changes";
import { logStaffAction } from "../admin/logs";
import {
	endMissionTest,
	switchMissionOff,
} from "../servers/mission-pools/end-test";
import { shareThings, withdrawThing } from "../social/moment-events-site";
import {
	changeWorkshopReview,
	openWorkshopReview,
	voidWorkshopReview,
} from "../workshop-reviews/store";
import {
	type Actor,
	type ClientSession,
	forbiddenError,
	isModerator,
	notifyUser,
	type ObjectId,
	toObjectId,
	WorkshopError,
} from "./common";
import { planEditedDesign, saveDesign, withDesign } from "./designer";
import { missionOf, pageEdit } from "./mission-rules";
import { requestRemoval } from "./publish/request";
import { tellRemoved } from "./removal-notice";
import { logIfStaff } from "./staff-log";
import {
	fieldsOf,
	insertParts,
	pickAMissionError,
	type SubmissionInput,
} from "./submission-fields";
import { assertLastChange } from "./submission-last-change";
import { canEditSubmission, findVisibleSubmission } from "./submission-queries";
import { ratingSummary } from "./submission-rules";
import {
	grantWorkshopTickets,
	reverseWorkshopTickets,
} from "./submission-tickets";
import { setSubmissionVote } from "./submission-votes";

/**
 * PATCH /submissions/:id — owner or moderator. Replaces fields, screenshots
 * and stats, and appends a changelog entry (legacy linked to a missing
 * /workshop/edit page; changelogs were only ever "Submission Created"). Of a
 * mission, and of one staff accepted, only title, description, pictures and
 * tags change here. `lastChangeId`: the last changelog entry the form showed.
 */
export async function updateSubmission(
	actor: Actor,
	id: string,
	input: SubmissionInput,
	changelog: { description: string; title: string },
	lastChangeId?: string | null
) {
	const doc = await findVisibleSubmission(id, actor);
	if (!canEditSubmission(doc, actor)) {
		throw forbiddenError();
	}
	const mission = doc.type === "Mission";
	if (input.type === "Mission" && !mission) {
		throw pickAMissionError();
	}
	const pageOnly = mission || doc.result === "accepted";
	// A designed item keeps its design: the form edits everything around it.
	const design = pageOnly ? null : await planEditedDesign(doc._id, input);
	// Once its creator picked where it goes, the price is part of that pick
	// (`setPlacement`): this form must not leave another one on the item.
	const picked = await WorkshopPlacementModel.exists({ submissionId: doc._id });
	const itemPrice = picked ? (doc.itemPrice ?? 0) : input.itemPrice;
	const set = pageOnly
		? pageEdit(input)
		: withDesign(fieldsOf({ ...input, itemPrice }), design);
	await withTransaction(async (session) => {
		const res = await WorkshopSubmissionModel.updateOne(
			// Staff may decide on it while its creator saves.
			{ _id: doc._id, result: doc.result ?? null },
			{ $set: set },
			{ session }
		);
		if (res.matchedCount === 0) {
			throw new WorkshopError(
				409,
				"SUBMISSION_CHANGED",
				"Staff just decided on this one. Reload the page and try again."
			);
		}
		await assertLastChange(doc._id, lastChangeId, session);
		await logIfStaff(
			actor,
			"edited workshop submission",
			doc,
			fieldChanges(doc, set),
			session
		);
		await saveDesign(session, actor, doc._id, design);
		await WorkshopImageModel.deleteMany({ workshopId: doc._id }, { session });
		if (!pageOnly) {
			await WorkshopStatModel.deleteMany({ workshopId: doc._id }, { session });
		}
		await insertParts(
			session,
			doc._id,
			pageOnly ? { ...input, weaponStats: [] } : input
		);
		await WorkshopChangelogModel.create(
			[
				{
					description: changelog.description,
					steamId: actor.steamId ?? undefined,
					title: changelog.title,
					userId: toObjectId(actor.id),
					workshopId: doc._id,
				},
			],
			{ session }
		);
		// Staff vote on what they read: a change clears their votes. An item
		// goes back to the creator's values; a mission keeps its servers.
		await changeWorkshopReview(
			doc._id,
			{
				by: actor.id,
				note:
					String(doc.userId) === actor.id
						? "The creator changed the submission."
						: "Staff changed the submission.",
				title: input.title,
				...(mission ? {} : { proposal: null }),
			},
			new Date(),
			session
		);
	});
	return { id: String(doc._id) };
}

/**
 * POST /submissions/:id/rating — deprecated alias of the vote
 * (PUT /submissions/:id/vote, ./submission-votes): yes = upvote, no = downvote.
 */
export async function rateSubmission(actor: Actor, id: string, yes: boolean) {
	const vote = await setSubmissionVote(actor, id, yes ? 1 : -1);
	return ratingSummary(vote.upvotes, vote.downvotes);
}

/** An item that is no longer accepted leaves the activity feed (#755). */
const withdrawPost = (
	doc: { _id: unknown; userId: ObjectId },
	session: ClientSession
) => withdrawThing("workshop_accepted", doc.userId, String(doc._id), session);

const removedError = () =>
	new WorkshopError(409, "SUBMISSION_REMOVED", "This submission was removed.");

/** Waiting for staff: only their vote decides on it. */
const isPending = (doc: { result?: string | null }) =>
	(doc.result ?? "pending") === "pending";

/** A mission staff took down stops on the game servers (#6580). */
const stopMission = (
	actor: Actor,
	_id: ObjectId,
	why: string,
	session: ClientSession
) => {
	const staff = {
		id: actor.id,
		name: actor.name || "Staff",
		steamId: actor.steamId,
	};
	return switchMissionOff(
		{
			log: (text, s) => logStaffAction(staff, text, { session: s }),
			submissionId: String(_id),
			why,
		},
		session
	);
};

/**
 * POST /submissions/:id/close. Its creator takes back one that is still open,
 * which ends the staff vote on it. A moderator takes down an accepted one. One
 * that waits for staff is declined by their vote only.
 */
export async function closeSubmission(
	actor: Actor,
	id: string,
	reason: string
) {
	const doc = await findVisibleSubmission(id, actor);
	const owner = String(doc.userId) === actor.id;
	if (owner && doc.result !== "accepted") {
		return await takeBack(doc._id, reason);
	}
	if (owner || !isModerator(actor.role)) {
		throw forbiddenError();
	}
	if (isPending(doc)) {
		throw new WorkshopError(
			409,
			"STAFF_VOTE_DECIDES",
			"Staff vote on this one. Vote to decline it instead."
		);
	}
	await withTransaction(async (session) => {
		// Two staff members at once: the first one's reason and message stay.
		const res = await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id, deleted: { $ne: true }, result: "accepted" },
			{ $set: { result: "closed_mod" } },
			{ session }
		);
		if (res.matchedCount === 0) {
			throw new WorkshopError(
				409,
				"NOT_ACCEPTED",
				"This one is not accepted any more. Reload the page."
			);
		}
		await closeByStaff(actor, doc, reason, session);
		await stopMission(actor, doc._id, "staff took it down", session);
		await logIfStaff(
			actor,
			"took down workshop submission",
			doc,
			` (${doc.result} -> closed_mod; reason: ${reason || "none"})`,
			session
		);
	});
	return { result: "closed_mod" as const };
}

async function takeBack(_id: ObjectId, reason: string) {
	const result: ReviewResult = "closed";
	await withTransaction(async (session) => {
		const res = await WorkshopSubmissionModel.updateOne(
			// A closed one keeps who closed it and why (#4183).
			{ _id, result: { $nin: ["accepted", "closed", "closed_mod"] } },
			{ $set: { remarks: reason, result } },
			{ session }
		);
		if (res.matchedCount === 0) {
			const accepted = await WorkshopSubmissionModel.exists({
				_id,
				result: "accepted",
			}).session(session);
			throw accepted
				? new WorkshopError(
						409,
						"ALREADY_ACCEPTED",
						"Staff just accepted this one."
					)
				: new WorkshopError(
						409,
						"ALREADY_CLOSED",
						"This one is already closed."
					);
		}
		await endMissionTest(
			{ submissionId: String(_id), why: "its maker took it back" },
			session
		);
		await voidWorkshopReview(
			_id,
			"The creator took it back.",
			new Date(),
			session
		);
	});
	return { result };
}

/** What closing takes back, and the message to the creator. */
async function closeByStaff(
	actor: Actor,
	doc: {
		_id: ObjectId;
		legacyId?: number | string | null;
		title: string;
		userId: ObjectId;
	},
	reason: string,
	session: ClientSession,
	message = `${workshopLabel(doc)} has been closed by a moderator. (Reason: ${reason})`
) {
	const result: ReviewResult = "closed_mod";
	await WorkshopSubmissionModel.updateOne(
		{ _id: doc._id },
		{ $set: { remarks: reason, result } },
		{ session }
	);
	await reverseWorkshopTickets(actor, doc, reason, session);
	await requestRemoval(session, doc._id);
	await withdrawPost(doc, session);
	await notifyUser(
		doc.userId,
		{
			message,
			payload: { href: `/workshop/${doc._id}`, workshopId: String(doc._id) },
			title: "Workshop Submission Closed",
			type: "workshop.closed",
		},
		session
	);
}

/**
 * The staff vote declined it, in the vote's transaction. `actor` cast the
 * deciding vote; `reason` is what its voters wrote, which the creator reads.
 */
export async function declineByVote(
	actor: Actor,
	id: string,
	reason: string,
	session: ClientSession
): Promise<void> {
	const doc = await findVisibleSubmission(id, actor);
	await closeByStaff(
		actor,
		doc,
		reason,
		session,
		`${workshopLabel(doc)} was declined by a staff vote. ${reason}`
	);
}

/**
 * POST /submissions/:id/review: put a closed submission to the staff vote
 * again. Its creator can't: they send it in again, or ask staff.
 */
export async function reviewAgain(actor: Actor, id: string) {
	const doc = await findVisibleSubmission(id, actor);
	if (!isModerator(actor.role) || String(doc.userId) === actor.id) {
		throw forbiddenError();
	}
	if (missionOf(doc)) {
		throw new WorkshopError(
			409,
			WORKSHOP_MISSION_ERROR_CODES.reviewMission,
			"Its maker sends a closed mission in again from Mission Maker"
		);
	}
	if (doc.deleted) {
		throw removedError();
	}
	const reviewId = await withTransaction(async (session) => {
		const res = await WorkshopSubmissionModel.updateOne(
			{
				_id: doc._id,
				deleted: { $ne: true },
				result: { $in: ["closed", "closed_mod"] },
			},
			{ $set: { result: "pending" } },
			{ session }
		);
		if (res.matchedCount === 0) {
			throw new WorkshopError(
				409,
				"NOT_CLOSED",
				"Only a closed submission can go to a new vote."
			);
		}
		return await openWorkshopReview(
			{
				creatorId: doc.userId,
				kind: "submission",
				subjectId: doc._id,
				title: doc.title,
			},
			new Date(),
			session
		);
	});
	return { result: "pending" as const, reviewId };
}

/**
 * How notification copy names a submission: its title, plus the legacy
 * number for imported ones — never the 24-character ObjectId.
 */
export function workshopLabel(doc: {
	legacyId?: number | string | null;
	title: string;
}): string {
	return doc.legacyId === null || doc.legacyId === undefined
		? `Your workshop submission "${doc.title}"`
		: `Workshop #${doc.legacyId} "${doc.title}"`;
}

/**
 * Mark it accepted, in the transaction of the staff vote that accepted it
 * (../workshop-reviews/vote.ts) and of the item it makes: all or nothing.
 */
export async function acceptSubmission(
	actor: Actor,
	id: string,
	tx: ClientSession
) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const doc = await findVisibleSubmission(id, actor);
	if (missionOf(doc)) {
		throw new WorkshopError(
			409,
			WORKSHOP_MISSION_ERROR_CODES.reviewMission,
			"Accept this mission with its review buttons, so it goes into mission pools"
		);
	}
	if (doc.deleted) {
		throw removedError();
	}
	await WorkshopSubmissionModel.updateOne(
		{ _id: doc._id },
		{ $set: { result: "accepted" } },
		{ session: tx }
	);
	const tickets = await grantWorkshopTickets(actor, doc, tx);
	const about = { id: String(doc._id), name: doc.title };
	await shareThings("workshop_accepted", doc.userId, [about], {
		session: tx,
	});
	const earned =
		tickets > 0
			? ` You earned ${tickets} ${tickets === 1 ? "ticket" : "tickets"}.`
			: "";
	await notifyUser(
		doc.userId,
		{
			message: `${workshopLabel(doc)} has been accepted into the game. Thank you for contributing to the community!${earned}`,
			payload: { href: `/workshop/${doc._id}`, workshopId: String(doc._id) },
			title: "Workshop Submission Accepted",
			type: "workshop.accepted",
		},
		tx
	);
	return { tickets, type: doc.type };
}

/** DELETE /submissions/:id — moderators only (soft delete). */
export async function deleteSubmission(
	actor: Actor,
	id: string,
	reason: string
) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const doc = await findVisibleSubmission(id, actor);
	await withTransaction(async (session) => {
		const { modifiedCount } = await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id, deleted: { $ne: true } },
			{ $set: { deleted: true, remarks: reason } },
			{ session }
		);
		// The same delete sent twice tells the creator once.
		if (modifiedCount === 1) {
			const about = { label: workshopLabel(doc), userId: doc.userId };
			await tellRemoved(actor, "submission", about, reason, session);
		}
		await reverseWorkshopTickets(actor, doc, reason, session);
		await requestRemoval(session, doc._id);
		await withdrawPost(doc, session);
		// Nobody can decide on it any more, so nothing else ends a test of it.
		await stopMission(actor, doc._id, "staff removed it", session);
		await voidWorkshopReview(
			doc._id,
			"The submission was removed.",
			new Date(),
			session
		);
	});
	return { ok: true };
}
