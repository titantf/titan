// The end of a quiz vote (#394). Whatever ends the vote closes the quiz first;
// then the job (jobs/vote-quizzes.ts) pays everybody who picked the correct
// option, one transaction per voter. The voter's ballot keeps what they got, so
// a second run, or one that was cut off, never pays anybody twice.
import {
	NotificationModel,
	ProfileModel,
	VoteModel,
	VoteQuizModel,
	VoteResultModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit, formatCredits } from "@hype/db/lib/wallet";

import { quote } from "../forum/notify";
import type { ClientSession, ObjectId } from "./common";
import type { QuizRow } from "./vote-quiz";
import { isResolved } from "./vote-rules";

/**
 * A ballot writes the open quiz of its vote, so it is never counted while the
 * quiz ends or its answer changes. False when the quiz is over; true for a vote
 * without one.
 */
export async function countQuizBallot(
	voteId: ObjectId,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const { matchedCount } = await VoteQuizModel.updateOne(
		{ endsAt: { $gt: now }, status: "open", voteId },
		{ $inc: { ballots: 1 } },
		{ session }
	);
	return (
		matchedCount === 1 ||
		!(await VoteQuizModel.exists({ voteId }).session(session))
	);
}

/** `due`: its end date passed. */
export type QuizEnd = "closed" | "deleted" | "due";

/**
 * End the open quiz of a vote. From here its answer shows and the job pays. A
 * vote deleted before its end shows and pays nothing: the way out for an author
 * who marked the wrong answer.
 */
export async function endQuiz(
	voteId: ObjectId,
	now: Date,
	session: ClientSession,
	why: QuizEnd
): Promise<void> {
	if (why === "deleted") {
		await VoteQuizModel.updateOne(
			{ endsAt: { $gt: now }, status: "open", voteId },
			{ $set: { settledAt: now, status: "cancelled" } },
			{ session }
		);
	}
	await VoteQuizModel.updateOne(
		{
			status: "open",
			voteId,
			...(why === "due" ? { endsAt: { $lte: now } } : {}),
		},
		// The queue runs the job at `endsAt`, so an early end pays at once too.
		{ $min: { endsAt: now }, $set: { status: "paying" } },
		{ session }
	);
}

/**
 * Close every quiz whose vote is over. One that was closed or removed without
 * its quiz (by hand, in the database) is found here. One that fails is noted and
 * keeps back neither the others nor their rewards (#6532).
 */
async function endDue(now: Date, result: PaidVoteQuizzes): Promise<void> {
	const open = await VoteQuizModel.find(
		{ status: "open" },
		{ endsAt: 1, voteId: 1 }
	).lean<Pick<QuizRow, "_id" | "endsAt" | "voteId">[]>();
	const votes = await VoteModel.find(
		{ _id: { $in: open.map((quiz) => quiz.voteId) } },
		{ deleted: 1, result: 1 }
	).lean();
	const byId = new Map(votes.map((vote) => [String(vote._id), vote]));
	const why = ({ endsAt, voteId }: (typeof open)[number]): QuizEnd | null => {
		const vote = byId.get(String(voteId));
		if (!vote || vote.deleted) {
			return "deleted";
		}
		if (endsAt <= now) {
			return "due";
		}
		return isResolved(vote.result) ? "closed" : null;
	};
	for (const quiz of open) {
		const end = why(quiz);
		if (!end) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per quiz
			await withTransaction((s) => endQuiz(quiz.voteId, now, s, end));
		} catch (error) {
			result.failed.push(`${quiz._id}: ${String(error)}`);
		}
	}
}

interface Winner {
	_id: ObjectId;
	userId: ObjectId;
}

/** Winners who get nothing: they made the vote or its answer, or left Titan. */
async function withoutReward(
	quiz: QuizRow,
	authorId: ObjectId | undefined,
	winners: readonly Winner[]
): Promise<Set<string>> {
	const profiles = await ProfileModel.find(
		{ userId: { $in: winners.map((row) => row.userId) } },
		{ userId: 1 }
	).lean();
	const here = new Set(profiles.map((row) => String(row.userId)));
	const none = winners
		.map((row) => String(row.userId))
		.filter((id) => !here.has(id));
	return new Set([...none, ...quiz.answerBy.map(String), String(authorId)]);
}

/** Pay one voter `cents` (0: only note that they are done). False: done before. */
async function payWinner(
	quiz: QuizRow,
	{ _id, userId }: Winner,
	cents: number,
	title: string
): Promise<boolean> {
	return await withTransaction(async (session) => {
		// Before the credits: whoever does not mark the ballot pays nothing.
		const marked = await VoteResultModel.updateOne(
			{ _id, quizReward: null },
			{ $set: { quizReward: cents } },
			{ session }
		);
		if (marked.modifiedCount !== 1 || cents === 0) {
			return false;
		}
		await credit(userId, "credits", cents, {
			reason: "vote.quiz",
			ref: { id: quiz.voteId, type: "Vote" },
			session,
		});
		await NotificationModel.insertMany(
			[
				{
					category: "activity" as const,
					message: `You picked the correct answer in "${title}" and got $${formatCredits(cents)} credits.`,
					payload: {
						href: `/forum/votes/${quiz.voteId}`,
						voteId: String(quiz.voteId),
					},
					// The bell only, as the result of a vote.
					push: false,
					recipientId: userId,
					title: "Correct answer",
					type: "vote.quiz",
				},
			],
			{ session }
		);
		return true;
	});
}

export interface PaidVoteQuizzes {
	/** Voters or quizzes that failed; the next run tries them again. */
	failed: string[];
	/** Voters who got a reward. */
	paid: number;
	/** Quizzes with nothing left to pay. */
	settled: number;
}

async function payQuiz(
	quiz: QuizRow,
	now: Date,
	result: PaidVoteQuizzes
): Promise<void> {
	const { _id, optionId, reward, voteId } = quiz;
	const failedBefore = result.failed.length;
	if (reward > 0) {
		// Extra votes with tickets are no answer.
		const winners = await VoteResultModel.find(
			{ optionId, quizReward: null, voteId, votingTicket: { $ne: true } },
			{ userId: 1 }
		)
			.sort({ _id: 1 })
			.lean<Winner[]>();
		const vote = await VoteModel.findById(voteId, {
			title: 1,
			userId: 1,
		}).lean();
		const title = quote(vote?.title ?? "a vote");
		const none = await withoutReward(quiz, vote?.userId, winners);
		for (const winner of winners) {
			const cents = none.has(String(winner.userId)) ? 0 : reward;
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction per voter
				if (await payWinner(quiz, winner, cents, title)) {
					result.paid += 1;
				}
			} catch (error) {
				result.failed.push(`${winner._id}: ${String(error)}`);
			}
		}
	}
	if (result.failed.length > failedBefore) {
		return;
	}
	const { modifiedCount } = await VoteQuizModel.updateOne(
		{ _id, status: "paying" },
		{ $set: { settledAt: now, status: "settled" } }
	);
	result.settled += modifiedCount;
}

/** Job body: close the quizzes of votes that are over and pay their rewards. */
export async function payVoteQuizzes(
	now = new Date()
): Promise<PaidVoteQuizzes> {
	const result: PaidVoteQuizzes = { failed: [], paid: 0, settled: 0 };
	await endDue(now, result);
	const quizzes = await VoteQuizModel.find({ status: "paying" })
		.sort({ endsAt: 1 })
		.lean<QuizRow[]>();
	for (const quiz of quizzes) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one quiz at a time
			await payQuiz(quiz, now, result);
		} catch (error) {
			result.failed.push(`${quiz._id}: ${String(error)}`);
		}
	}
	return result;
}
