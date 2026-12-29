// What a ballot is checked against, in its own transaction: the vote and its
// options as they are at that moment, not as they were when the page was read.
import { VoteModel, VoteOptionModel } from "@hype/db";

import { type ClientSession, type ObjectId, WorkshopError } from "./common";
import { isVotingOpen } from "./vote-rules";

/** Every ballot writes its vote, so many at once wait for each other. */
export const BALLOT_TX = { maxRetries: 30 };

export const voteClosedError = () =>
	new WorkshopError(409, "VOTE_CLOSED", "This vote is closed");

/**
 * The vote and the options this ballot counts for. Refuses a vote that is
 * closed, tickets where they are not allowed and an option that is not (or no
 * longer) one of its answers.
 */
export async function openBallot(
	voteId: ObjectId,
	input: { optionIds: string[]; ticket: boolean },
	now: Date,
	session: ClientSession
) {
	// Writes the vote, so an edit, a close or a delete at the same moment cannot
	// slip in between: one of the two runs again and sees the other (#4852).
	const vote = await VoteModel.findOneAndUpdate(
		{ _id: voteId },
		{ $set: { updatedAt: now } },
		{ returnDocument: "after", session, timestamps: false }
	).lean();
	if (!(vote && isVotingOpen(vote, now.getTime()))) {
		throw voteClosedError();
	}
	if (input.ticket && !vote.allowVotingTickets) {
		throw new WorkshopError(
			400,
			"TICKETS_NOT_ALLOWED",
			"Voting tickets are not allowed on this vote"
		);
	}
	const options = await VoteOptionModel.find({ voteId }, { _id: 1 })
		.session(session)
		.lean();
	const validIds = new Set(options.map((option) => String(option._id)));
	const wanted = [...new Set(input.optionIds)];
	if (wanted.length === 0 || wanted.some((id) => !validIds.has(id))) {
		throw new WorkshopError(400, "INVALID_OPTION", "Invalid option");
	}
	return { chosen: vote.allowMultiple ? wanted : wanted.slice(0, 1), vote };
}
