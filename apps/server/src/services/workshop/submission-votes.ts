// Up and down votes on workshop submissions.
//
// One vote per player and submission, stored as a `WorkshopRating` row
// (`response: true` = up, `false` = down, no row = no vote), so the Yes / Nope
// ratings from before are votes without a migration. The submission's
// counters and its two sort keys move in the same transaction as the row.
// A vote never pays anything: no credits, gems, items or XP.
import type { SetVoteResult, VoteValue } from "@hype/contracts/workshop-social";
import {
	WorkshopCollectionModel,
	WorkshopRatingModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import type { Actor, ObjectId } from "./common";
import { toObjectId, WorkshopError } from "./common";
import { voteDelta, voteOfResponse, voteSortKeys } from "./social-rules";
import { retryOnDuplicate, SOCIAL_TX_RETRIES } from "./social-tx";
import { findVisibleSubmission } from "./submission-queries";

const counter = (value: unknown): number =>
	typeof value === "number" && value > 0 ? value : 0;

/**
 * Collections keep the combined net score of their items (their "Top"
 * sort). Moved after the vote committed: it is a derived number on other
 * players' documents, and the nightly `workshop-recount` job corrects it if
 * this update is ever lost.
 */
async function moveCollectionScores(
	submissionId: ObjectId,
	delta: number
): Promise<void> {
	try {
		await WorkshopCollectionModel.updateMany(
			{ "items.submissionId": submissionId },
			{ $inc: { score: delta } },
			{ timestamps: false }
		);
	} catch (error) {
		logEvent(
			"warn",
			{
				action: "workshop.collection_score_failed",
				submissionId: String(submissionId),
			},
			error
		);
	}
}

/**
 * PUT /submissions/:id/vote: set the caller's vote to `value` (1 up, -1
 * down, 0 none). An explicit target state: a retry or a double click never
 * flips it back. Nobody votes on their own submission (clearing an old vote
 * is still allowed).
 */
export async function setSubmissionVote(
	actor: Actor,
	id: string,
	value: VoteValue
): Promise<SetVoteResult> {
	const doc = await findVisibleSubmission(id, actor);
	if (value !== 0 && String(doc.userId) === actor.id) {
		throw new WorkshopError(
			403,
			"OWN_SUBMISSION",
			"You cannot vote on your own submission"
		);
	}
	const userId = toObjectId(actor.id);
	const workshopId = doc._id;
	const outcome = await retryOnDuplicate(() =>
		withTransaction(
			async (session) => {
				const existing = await WorkshopRatingModel.findOne({
					userId,
					workshopId,
				})
					.session(session)
					.lean();
				const from = voteOfResponse(existing?.response);
				if (from === value) {
					const current = await WorkshopSubmissionModel.findById(workshopId)
						.session(session)
						.select({ ratingNo: 1, ratingYes: 1 })
						.lean();
					return {
						downvotes: counter(current?.ratingNo),
						moved: 0,
						upvotes: counter(current?.ratingYes),
					};
				}
				if (value === 0) {
					await WorkshopRatingModel.deleteOne({ userId, workshopId }).session(
						session
					);
				} else if (existing) {
					await WorkshopRatingModel.updateOne(
						{ _id: existing._id },
						{ $set: { createdAt: new Date(), response: value === 1 } },
						{ session }
					);
				} else {
					await WorkshopRatingModel.create(
						[
							{
								response: value === 1,
								steamId: actor.steamId ?? undefined,
								userId,
								workshopId,
							},
						],
						{ session }
					);
				}
				const { down, up } = voteDelta(from, value);
				const updated = await WorkshopSubmissionModel.findOneAndUpdate(
					{ _id: workshopId },
					{ $inc: { ratingNo: down, ratingYes: up } },
					{ returnDocument: "after", session, timestamps: false }
				)
					.select({ ratingNo: 1, ratingYes: 1 })
					.lean();
				const upvotes = counter(updated?.ratingYes);
				const downvotes = counter(updated?.ratingNo);
				await WorkshopSubmissionModel.updateOne(
					{ _id: workshopId },
					{ $set: voteSortKeys(upvotes, downvotes) },
					{ session, timestamps: false }
				);
				return { downvotes, moved: up - down, upvotes };
			},
			{ maxRetries: SOCIAL_TX_RETRIES }
		)
	);
	if (outcome.moved !== 0) {
		await moveCollectionScores(workshopId, outcome.moved);
	}
	return {
		downvotes: outcome.downvotes,
		myVote: value,
		score: outcome.upvotes - outcome.downvotes,
		upvotes: outcome.upvotes,
	};
}
