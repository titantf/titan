// What becomes of a suggested weapon change (titantf/titan#1706): the job ends
// the votes that ran their time, and the ones that passed go to the staff vote
// (#1824, ../workshop-reviews/vote.ts). When staff accept one, the next version
// of the list is saved in the same step.

import { attributesOf, sameAttributes } from "@hype/contracts/balance/changes";
import {
	type BalanceAttribute,
	listItem,
	listTitle,
} from "@hype/contracts/balance/lists";
import {
	BALANCE_REASON_MAX,
	type BalanceSuggestion,
	votePasses,
	withSuggestion,
} from "@hype/contracts/balance/suggestions";
import { BalanceSuggestionModel, type mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError, notFound } from "../../lib/errors";
import { Failures } from "../../lib/failures";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { type Actor, notifyUser, toObjectId } from "../workshop/common";
import {
	changeWorkshopReview,
	openWorkshopReview,
} from "../workshop-reviews/store";
import {
	type BalanceProposal,
	checkedProposal,
	editsNow,
} from "./staff-changes";
import {
	type SuggestionDoc,
	suggestionDetail,
	weaponName,
} from "./suggestions";
import { addVersion, applyEdits, type LogBalance } from "./versions";

type Session = mongoose.ClientSession;

export const BALANCE_DECIDED = {
	code: "BALANCE_DECIDED",
	description: "The suggestion does not wait for this any more",
	status: 409,
};

export const BALANCE_OWN_VALUES = {
	code: "OWN_SUBMISSION",
	description: "It is your own suggestion: other staff decide on it",
	status: 403,
};

/** Votes one run of the job ends; the next run takes the rest. */
const CLOSE_BATCH = 200;

const tellAuthor = (
	doc: SuggestionDoc,
	title: string,
	message: string,
	session: Session
) =>
	notifyUser(
		doc.userId,
		{
			message,
			payload: { href: `/workshop/balance/${String(doc._id)}` },
			title,
			type: "balance.suggestion",
		},
		session
	);

/** Ends one vote; false when a run at the same moment did it already. */
const closeVote = (doc: SuggestionDoc): Promise<boolean> =>
	withTransaction(async (session) => {
		const passed = votePasses(doc.upvotes, doc.downvotes);
		const { modifiedCount } = await BalanceSuggestionModel.updateOne(
			// The numbers it was decided on: a vote in between waits for the next run.
			{
				_id: doc._id,
				downvotes: doc.downvotes,
				status: "open",
				upvotes: doc.upvotes,
			},
			passed
				? { $set: { status: "passed" } }
				: {
						$set: { decidedAt: new Date(), status: "failed" },
						$unset: { openKey: 1 },
					},
			{ session }
		);
		if (modifiedCount === 0) {
			return false;
		}
		if (passed) {
			await openSuggestionReview(doc, new Date(), session);
		}
		const votes = `${doc.upvotes} for, ${doc.downvotes} against`;
		const weapon = weaponName(doc);
		await (passed
			? tellAuthor(
					doc,
					`Your ${listItem(doc.list)} change passed the vote`,
					`${weapon}: ${votes}. Staff vote on it next.`,
					session
				)
			: tellAuthor(
					doc,
					`Your ${listItem(doc.list)} change did not pass the vote`,
					`${weapon}: ${votes}.`,
					session
				));
		return true;
	});

/**
 * Ends the votes whose time is over. One that fails stays open for the next
 * run and does not hold up the votes after it.
 */
export async function closeBalanceVotes(
	signal?: AbortSignal
): Promise<{ closed: number }> {
	const due = await BalanceSuggestionModel.find({
		closesAt: { $lte: new Date() },
		status: "open",
	})
		.sort({ closesAt: 1 })
		.limit(CLOSE_BATCH)
		.lean<SuggestionDoc[]>();
	const failures = new Failures();
	let closed = 0;
	for (const doc of due) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one transaction at a time
		const done = await failures.run(
			{ action: "balance.vote_close_failed", suggestionId: String(doc._id) },
			() => closeVote(doc)
		);
		closed += done ? 1 : 0;
	}
	failures.throwIfAny("votes on weapon changes could not be closed");
	return { closed };
}

/** Suggestions that wait for a staff decision. */
export const countPassedSuggestions = async (): Promise<number> =>
	await BalanceSuggestionModel.countDocuments({ status: "passed" });

const decidedMeanwhile = () =>
	new HttpError(
		409,
		BALANCE_DECIDED.code,
		"This suggestion does not wait for a decision any more. Load the page again."
	);

async function findSuggestion(id: string): Promise<SuggestionDoc> {
	const doc = await BalanceSuggestionModel.findById(id).lean<SuggestionDoc>();
	if (!doc) {
		throw notFound("There is no such suggestion");
	}
	return doc;
}

/** What the staff vote on a suggestion is about: as suggested, unless staff set other values. */
export const suggestionProposal = (
	doc: Pick<SuggestionDoc, "after" | "before" | "list" | "reason" | "weaponId">,
	fromStaff: BalanceProposal | null
): BalanceProposal =>
	fromStaff ?? {
		edits: [{ after: doc.after, before: doc.before, id: doc.weaponId }],
		list: doc.list,
		note: "",
	};

/** Puts a suggestion that passed the player vote to the staff vote. */
export const openSuggestionReview = (
	doc: SuggestionDoc,
	now: Date,
	session: Session
): Promise<string> =>
	openWorkshopReview(
		{
			creatorId: doc.userId,
			kind: "suggestion",
			subjectId: doc._id,
			title: `${listTitle(doc.list)}: ${weaponName(doc)}`,
		},
		now,
		session
	);

/**
 * PUT /balance/suggestions/:id/proposal: other values for a suggestion that
 * passed the player vote. Clears the staff votes given so far. Never by the
 * player who suggested it, whatever their role.
 */
export async function proposeSuggestionValues(
	staff: StaffActor,
	id: string,
	input: { attributes: BalanceAttribute[]; base: number; note: string }
): Promise<{ reviewId: string }> {
	const { list, userId, weaponId } = await findSuggestion(id);
	if (String(userId) === String(staff.id)) {
		throw new HttpError(
			403,
			BALANCE_OWN_VALUES.code,
			"You suggested this change, so other staff decide what goes live."
		);
	}
	const proposal = await checkedProposal({
		base: input.base,
		edits: [{ attributes: input.attributes, id: weaponId }],
		list,
		note: input.note,
	});
	return await withTransaction(async (session) => {
		const doc = await passedSuggestion(id, session);
		const now = new Date();
		const reviewId = await openSuggestionReview(doc, now, session);
		await changeWorkshopReview(
			doc._id,
			{ by: staff.id, note: `${staff.name} changed the values.`, proposal },
			now,
			session
		);
		await logStaffAction(
			staff,
			`set other values for a suggested ${list} change, ${weaponName(doc)} (staff vote ${reviewId})`,
			{ session }
		);
		return { reviewId };
	});
}

async function passedSuggestion(
	id: string,
	session: Session
): Promise<SuggestionDoc> {
	const doc = await BalanceSuggestionModel.findOne({
		_id: id,
		status: "passed",
	})
		.session(session)
		.lean<SuggestionDoc>();
	if (!doc) {
		throw decidedMeanwhile();
	}
	return doc;
}

/**
 * The staff vote accepted it, in the vote's transaction. Only what was voted
 * on goes in: whatever else changed on the weapon since stays.
 */
export async function acceptSuggestion(
	id: string,
	fromStaff: BalanceProposal | null,
	{ log, staffId }: { log: LogBalance; staffId: string },
	session: Session
): Promise<void> {
	const doc = await passedSuggestion(id, session);
	const { list, weaponId } = doc;
	const proposal = suggestionProposal(doc, fromStaff);
	const { note } = proposal;
	let result: BalanceAttribute[] = [];
	let asSuggested = true;
	const detail = await addVersion(
		{ list, log, note, session, userId: staffId },
		(live) => {
			const changes = applyEdits(
				list,
				live,
				editsNow(proposal, live),
				// What players read about a ban: from staff, else from who suggested it.
				note || doc.reason
			);
			result = attributesOf(list, changes, weaponId) ?? [];
			const voted = withSuggestion(
				doc.before,
				doc.after,
				attributesOf(list, live, weaponId) ?? []
			);
			asSuggested = sameAttributes(result, voted);
			return Promise.resolve({ changes, restored: null, source: "vote" });
		}
	);
	await decide(
		doc,
		{
			$set: {
				...(asSuggested ? {} : { accepted: result }),
				decidedAt: new Date(),
				decidedBy: toObjectId(staffId),
				note,
				status: "accepted",
				version: detail.version,
			},
			$unset: { openKey: 1 },
		},
		session
	);
	await tellAuthor(
		doc,
		`Your ${listItem(list)} change is accepted`,
		`${weaponName(doc)}: servers load it at their next map change.`,
		session
	);
}

/** Writes the decision, unless somebody decided it since `doc` was read. */
async function decide(
	doc: SuggestionDoc,
	update: mongoose.UpdateQuery<SuggestionDoc>,
	session: Session
): Promise<void> {
	const { modifiedCount } = await BalanceSuggestionModel.updateOne(
		{ _id: doc._id, status: doc.status },
		update,
		{ session }
	);
	if (modifiedCount === 0) {
		throw decidedMeanwhile();
	}
}

async function decline(
	doc: SuggestionDoc,
	staffId: string,
	reason: string,
	session: Session
): Promise<void> {
	await decide(
		doc,
		{
			$set: {
				decidedAt: new Date(),
				decidedBy: toObjectId(staffId),
				note: reason.slice(0, BALANCE_REASON_MAX),
				status: "declined",
			},
			$unset: { openKey: 1 },
		},
		session
	);
	await tellAuthor(
		doc,
		`Your ${listItem(doc.list)} change was declined`,
		`${weaponName(doc)}: ${reason}`,
		session
	);
}

/** The staff vote declined it, in the vote's transaction. */
export async function declineByVote(
	id: string,
	staffId: string,
	reason: string,
	session: Session
): Promise<void> {
	await decline(await passedSuggestion(id, session), staffId, reason, session);
}

/**
 * Takes one off the site while players vote on it (moderation). One that
 * passed is declined by the staff vote only.
 */
export async function declineSuggestion({
	id,
	log,
	reason,
	staff,
}: {
	id: string;
	log: LogBalance;
	reason: string;
	staff: Actor;
}): Promise<BalanceSuggestion> {
	const doc = await findSuggestion(id);
	if (doc.status !== "open") {
		throw decidedMeanwhile();
	}
	await withTransaction(async (session) => {
		await decline(doc, staff.id, reason, session);
		await log(
			`declined a suggested ${doc.list} change, ${weaponName(doc)}: ${reason}`,
			session
		);
	});
	return suggestionDetail(id, staff);
}
