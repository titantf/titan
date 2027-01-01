// Hourly care of the open Workshop reviews (job `admin-workshop-review-sweep`,
// jobs/pkg-admin.ts):
// - whatever waits for staff without a vote gets one: what was sent in before
//   the vote existed, or by a script;
// - voters who have not voted are reminded once, and an overdue vote is handed
//   to root once, with the rules for bans (../admin/staff-vote.ts).
// One that fails waits for the next run and does not hold up the others.
import type { WorkshopReviewKind } from "@hype/contracts/workshop-reviews";
import {
	BalanceSuggestionModel,
	type mongoose,
	WorkshopReviewModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { careForVote } from "../admin/staff-vote";
import { openSuggestionReview } from "../balance/suggestion-decisions";
import type { SuggestionDoc } from "../balance/suggestions";
import {
	openWorkshopReview,
	type ReviewRow,
	reviewName,
	votesText,
	WORKSHOP_VOTE,
	workshopReviewHref,
} from "./store";

type ObjectId = mongoose.Types.ObjectId;

export interface WorkshopSweepResult {
	escalated: number;
	opened: number;
	reminded: number;
}

const BATCH = 200;

interface Waiting {
	_id: ObjectId;
	mission?: { missionId?: unknown } | null;
	title: string;
	userId: ObjectId;
}

const waiting = {
	deleted: { $in: [false, null] },
	result: { $in: ["pending" as const, null] },
};

/** Opens the vote, unless it was decided or taken back since it was read. */
async function openForSubmission(id: ObjectId, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const doc = await WorkshopSubmissionModel.findOne({ ...waiting, _id: id })
			.select({ "mission.missionId": 1, title: 1, userId: 1 })
			.session(session)
			.lean<Waiting>();
		if (!doc) {
			return false;
		}
		const kind: WorkshopReviewKind = doc.mission?.missionId
			? "mission"
			: "submission";
		await openWorkshopReview(
			{ creatorId: doc.userId, kind, subjectId: doc._id, title: doc.title },
			now,
			session
		);
		return true;
	});
}

async function openForSuggestion(id: ObjectId, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const doc = await BalanceSuggestionModel.findOne({
			_id: id,
			status: "passed",
		})
			.session(session)
			.lean<SuggestionDoc>();
		if (!doc) {
			return false;
		}
		await openSuggestionReview(doc, now, session);
		return true;
	});
}

async function openMissing(now: Date, failures: Failures): Promise<number> {
	const running = await WorkshopReviewModel.distinct("subjectId", {
		status: "open",
	});
	const without = { _id: { $nin: running } };
	const [submissions, suggestions] = await Promise.all([
		WorkshopSubmissionModel.find({ ...waiting, ...without }, { _id: 1 })
			.sort({ createdAt: 1 })
			.limit(BATCH)
			.lean<{ _id: ObjectId }[]>(),
		BalanceSuggestionModel.find({ ...without, status: "passed" }, { _id: 1 })
			.limit(BATCH)
			.lean<{ _id: ObjectId }[]>(),
	]);
	let opened = 0;
	for (const { _id } of submissions) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction each, in order
		const done = await failures.run(
			{ action: "workshop_review.open_failed", submissionId: String(_id) },
			() => openForSubmission(_id, now)
		);
		opened += done ? 1 : 0;
	}
	for (const { _id } of suggestions) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction each, in order
		const done = await failures.run(
			{ action: "workshop_review.open_failed", suggestionId: String(_id) },
			() => openForSuggestion(_id, now)
		);
		opened += done ? 1 : 0;
	}
	return opened;
}

/** Puts everything that waits for staff to the vote. */
export async function openMissingReviews(now = new Date()): Promise<number> {
	const failures = new Failures();
	const opened = await openMissing(now, failures);
	failures.throwIfAny("staff votes on the Workshop could not be opened");
	return opened;
}

export async function sweepWorkshopReviews(
	now = new Date()
): Promise<WorkshopSweepResult> {
	const failures = new Failures();
	const result: WorkshopSweepResult = {
		escalated: 0,
		opened: await openMissing(now, failures),
		reminded: 0,
	};
	const rows = await WorkshopReviewModel.find({ status: "open" })
		.sort({ openedAt: 1 })
		.limit(BATCH)
		.lean<ReviewRow[]>();
	for (const row of rows) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per vote, in order
		const step = await failures.run(
			{ action: "workshop_review.sweep_failed", reviewId: String(row._id) },
			() => careFor(row, now)
		);
		if (step) {
			result[step] += 1;
		}
	}
	failures.throwIfAny("staff votes on the Workshop could not be looked after");
	return result;
}

function careFor(row: ReviewRow, now: Date) {
	const href = workshopReviewHref(row._id);
	const count = `${votesText(row.votes)}, ${row.required} needed`;
	return careForVote(
		WORKSHOP_VOTE,
		row,
		{
			overdue: () => ({
				href,
				message: `${reviewName(row)}. The vote is overdue (${count}). Nothing goes live until it is decided: decide it or ask staff to vote.`,
				title: "Staff vote overdue",
			}),
			reminder: () => ({
				href,
				message: `${reviewName(row)} is still waiting for your vote (${count}).`,
				title: "Your vote is still needed",
			}),
		},
		now
	);
}
