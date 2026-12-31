// Votes of the Voting Board for the `vote-notices` job (#262): a new one is
// for every active player, its result for who voted.
import {
	NotificationModel,
	ProfileModel,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";
import { quote } from "../forum/notify";
import { authorOf, loadAuthors } from "../workshop/common";
import { shownAnswerOf } from "../workshop/vote-quiz-views";
import { isResolved, isVotingOpen, voteText } from "../workshop/vote-rules";
import {
	type FindSubject,
	idsAfter,
	NOTICE_PAGE,
	type NoticePage,
	type ObjectId,
	pageOf,
	resultLine,
	type Tell,
} from "./subject";

/** Votes are public, so the page of a vote is for every player. */
async function everybody(after: ObjectId | null): Promise<NoticePage> {
	const rows = await ProfileModel.find({ userId: idsAfter(after) })
		.select({ userId: 1 })
		.sort({ userId: 1 })
		.limit(NOTICE_PAGE)
		.lean();
	return pageOf(rows.map((row) => row.userId));
}

/** One row per option picked, so a player can have several. */
async function votersOf(
	voteId: ObjectId,
	after: ObjectId | null
): Promise<NoticePage> {
	const rows = await VoteResultModel.aggregate<{ _id: ObjectId }>([
		{ $match: { userId: idsAfter(after), voteId } },
		{ $group: { _id: "$userId" } },
		{ $sort: { _id: 1 } },
		{ $limit: NOTICE_PAGE },
	]);
	return pageOf(rows.map((row) => row._id));
}

/** As the page of the vote counts: votes cast with a ticket do not decide. */
async function outcomeOf(voteId: ObjectId): Promise<string> {
	const [options, counts] = await Promise.all([
		VoteOptionModel.find({ voteId }, { legacyId: 1, text: 1 }).lean(),
		VoteResultModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: { voteId, votingTicket: { $ne: true } } },
			{ $group: { _id: "$optionId", n: { $sum: 1 } } },
		]),
	]);
	const byOption = new Map(counts.map(({ _id, n }) => [String(_id), n]));
	return resultLine(
		options.map((option) => ({
			name: voteText(option, option.text),
			votes: byOption.get(String(option._id)) ?? 0,
		})),
		counts.reduce((sum, { n }) => sum + n, 0)
	);
}

export const findVote: FindSubject = async (id, now) => {
	const vote = await VoteModel.findById(id, {
		deleted: 1,
		endsAt: 1,
		legacyId: 1,
		official: 1,
		result: 1,
		title: 1,
		userId: 1,
	}).lean();
	if (!vote || vote.deleted) {
		return null;
	}
	const authorId = vote.userId;
	const voteId = String(id);
	const title = quote(voteText(vote, vote.title));
	const tell =
		(text: {
			message: string;
			senderId?: ObjectId;
			title: string;
			type: "vote.new" | "vote.result";
		}): Tell =>
		async (to, session) => {
			await NotificationModel.insertMany(
				to.map((recipientId) => ({
					...text,
					category: "activity" as const,
					payload: { href: `/forum/votes/${voteId}`, voteId },
					// The bell only: nobody asked for a push about these.
					push: false,
					recipientId,
				})),
				{ session }
			);
		};
	return {
		audience: everybody,
		authorId,
		authorKnows: isResolved(vote.result),
		closed: !isVotingOpen(vote, now.getTime()),
		// One without an end date is closed by hand.
		ends: true,
		featured: vote.official,
		opened: async () => {
			const author = authorOf(await loadAuthors([authorId]), authorId);
			return tell({
				message: `${author.name} started a vote: "${title}"`,
				senderId: authorId,
				title: "New vote",
				type: "vote.new",
			});
		},
		result: async () => {
			const answer = await shownAnswerOf(vote, now);
			const correct = answer
				? `. The correct answer is "${quote(answer)}"`
				: "";
			return tell({
				message: `${await outcomeOf(id)}: "${title}"${correct}`,
				title: "Vote results",
				type: "vote.result",
			});
		},
		voters: (after) => votersOf(id, after),
	};
};
