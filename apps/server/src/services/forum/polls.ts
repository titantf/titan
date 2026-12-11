// Polls attached to threads (legacy poll / poll_option / poll_result,
// vote_poll.php). Fixes vs legacy: expiry is enforced, the option must belong
// to the thread's poll, and one vote per user is a unique index.
import type { PollView } from "@hype/contracts/forum";
import type { Poll, PollOption } from "@hype/db";
import {
	FORUM_SCORE,
	ForumThreadModel,
	PollModel,
	PollOptionModel,
	PollVoteModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { ForumError, isDuplicateKey } from "./errors";
import type { ObjectId } from "./mongo";
import { Types } from "./mongo";
import type { Viewer } from "./shared";
import { findThread, isObjectIdString } from "./shared";

export type { PollView } from "@hype/contracts/forum";

type PollDoc = Poll & { _id: ObjectId };
type OptionDoc = PollOption & { _id: ObjectId };

export function pollExpiresAt(poll: Pick<Poll, "createdAt" | "length">) {
	return poll.length > 0
		? new Date(new Date(poll.createdAt).getTime() + poll.length * 1000)
		: null;
}

export function isPollExpired(
	poll: Pick<Poll, "createdAt" | "length">,
	now = Date.now()
): boolean {
	const expiresAt = pollExpiresAt(poll);
	return expiresAt !== null && now > expiresAt.getTime();
}

export async function getPollView(
	pollId: ObjectId | string,
	viewerId?: string
): Promise<PollView | null> {
	const poll = await PollModel.findById(pollId).lean<PollDoc>();
	if (!poll) {
		return null;
	}
	const [options, counts, mine] = await Promise.all([
		PollOptionModel.find({ pollId: poll._id })
			.sort({ position: 1, _id: 1 })
			.lean<OptionDoc[]>(),
		PollVoteModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: { pollId: poll._id } },
			{ $group: { _id: "$optionId", n: { $sum: 1 } } },
		]),
		viewerId && isObjectIdString(viewerId)
			? PollVoteModel.findOne({
					pollId: poll._id,
					userId: new Types.ObjectId(viewerId),
				}).lean()
			: Promise.resolve(null),
	]);
	const byOption = new Map(counts.map((c) => [String(c._id), c.n]));
	const optionViews = options.map((o) => ({
		id: String(o._id),
		name: o.name,
		votes: byOption.get(String(o._id)) ?? 0,
	}));
	const expiresAt = pollExpiresAt(poll);
	return {
		createdAt: new Date(poll.createdAt).toISOString(),
		expired: isPollExpired(poll),
		expiresAt: expiresAt?.toISOString() ?? null,
		id: String(poll._id),
		length: poll.length,
		myVote: mine ? String(mine.optionId) : null,
		options: optionViews,
		question: poll.question,
		totalVotes: optionViews.reduce((sum, o) => sum + o.votes, 0),
	};
}

/** Cast a vote on the poll of `threadParam` (+1 trending score). */
export async function votePoll(
	viewer: Viewer,
	threadParam: string,
	optionId: string
): Promise<PollView> {
	if (!isObjectIdString(optionId)) {
		throw new ForumError(400, "INVALID_OPTION", "Invalid poll option.");
	}
	const pollId = await withTransaction(async (session) => {
		const thread = await findThread(threadParam, { session });
		if (!thread.pollId) {
			throw new ForumError(404, "NO_POLL", "This thread has no poll.");
		}
		const poll = await PollModel.findById(thread.pollId)
			.session(session)
			.lean<PollDoc>();
		if (!poll) {
			throw new ForumError(404, "NO_POLL", "This thread has no poll.");
		}
		if (isPollExpired(poll)) {
			throw new ForumError(400, "POLL_EXPIRED", "The poll has expired.");
		}
		const option = await PollOptionModel.exists({
			_id: new Types.ObjectId(optionId),
			pollId: poll._id,
		}).session(session);
		if (!option) {
			throw new ForumError(400, "INVALID_OPTION", "Invalid poll option.");
		}
		await PollVoteModel.create(
			[
				{
					optionId: new Types.ObjectId(optionId),
					pollId: poll._id,
					userId: new Types.ObjectId(viewer.id),
				},
			],
			{ session }
		);
		await ForumThreadModel.updateOne(
			{ _id: thread._id },
			{ $inc: { score: FORUM_SCORE.pollVote } },
			{ session }
		);
		return poll._id;
	}).catch((error: unknown) => {
		if (isDuplicateKey(error)) {
			return null; // unique (poll, user) index: already voted
		}
		throw error;
	});
	if (!pollId) {
		throw new ForumError(409, "ALREADY_VOTED", "You already voted.");
	}
	const view = await getPollView(pollId, viewer.id);
	if (!view) {
		throw new ForumError(404, "NO_POLL", "This thread has no poll.");
	}
	return view;
}
