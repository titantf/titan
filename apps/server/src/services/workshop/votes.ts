// Community votes — writes (legacy external/events/src/html/vote*.php):
// create (costs a voting ticket), edit, delete, close/accept and ballots
// (normal ballots pay a random credit reward; ticket ballots cost tickets).
// Reads live in ./vote-queries, pure rules in ./vote-rules.
import {
	mongoose,
	type ReviewResult,
	type VoteCategory,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { cardMessage } from "../discord-feeds/card";
import { postInBackground } from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { previewText } from "../events/queries";
import { shareThings, withdrawThing } from "../social/moment-events-site";
import { announceLater } from "../vote-notices/announce";
import {
	type Actor,
	forbiddenError,
	isDuplicateKey,
	isMaster,
	isModerator,
	normalizeTags,
	notifyUser,
	type ObjectId,
	toObjectId,
	WorkshopError,
} from "./common";
import { tellRemoved } from "./removal-notice";
import { logIfStaff, logVoteEdit } from "./staff-log";
import { consumeVotingTickets } from "./tickets";
import { keepBetTerms } from "./vote-bet-lock";
import { countBallot, endVoteBets } from "./vote-bet-settle";
import { canEditVote, findVisibleVote, ownerMayClose } from "./vote-queries";
import { editedQuiz, newQuiz, saveQuiz } from "./vote-quiz";
import type { QuizInput } from "./vote-quiz-rules";
import { countQuizBallot, endQuiz } from "./vote-quiz-settle";
import { isVotingOpen, rollPayout } from "./vote-rules";

/* --------------------------------- writes --------------------------------- */

export interface VoteInput {
	allowMultiple: boolean;
	allowVotingTickets: boolean;
	banner: string;
	/** Left out: "none" on create, unchanged on edit (#399). */
	category?: VoteCategory;
	description: string;
	/** null = no end. */
	endsAt: Date | null;
	/** Cents; honoured only for root ("master"). */
	maxReward?: number;
	minReward?: number;
	/** Honoured only for moderators. */
	official?: boolean;
	options: string[];
	/** null = no quiz; left out on edit: unchanged (#394). */
	quiz?: QuizInput | null;
	tags: string[];
	title: string;
}

function rewardsFor(actor: Actor, input: Partial<VoteInput>) {
	if (!isMaster(actor.role)) {
		return null;
	}
	const min = input.minReward ?? 0;
	const max = input.maxReward ?? 0;
	if (max > 0 && min > max) {
		throw new WorkshopError(
			422,
			"INVALID_REWARD",
			"Min reward cannot exceed max reward"
		);
	}
	return { maxReward: max, minReward: min };
}

const cleanOptions = (options: string[]) =>
	options.map((o) => o.trim()).filter((o) => o.length > 0);

const VOTE_POST_LABELS = {
	accepted: "Vote accepted",
	closed: "Vote closed",
	new: "New vote",
} as const;

/** The vote in the community Discord, once per step. */
function postVote(
	step: keyof typeof VOTE_POST_LABELS,
	vote: { _id: ObjectId; description?: string | null; title: string }
): void {
	const id = String(vote._id);
	postInBackground(
		"votes",
		`${step}:${id}`,
		cardMessage({
			author: VOTE_POST_LABELS[step],
			description: discordText(previewText(vote.description ?? ""), 600),
			title: discordText(vote.title, 256),
			url: `/forum/votes/${id}`,
		})
	);
}

const voteClosedError = () =>
	new WorkshopError(409, "VOTE_CLOSED", "This vote is closed");

const alreadyVotedError = (cause?: unknown) =>
	new WorkshopError(409, "ALREADY_VOTED", "You already voted", { cause });

/**
 * POST /votes — costs 1 voting ticket (legacy vote_new.php). `requestId` is
 * the request's Idempotency-Key: stored on the vote under a unique
 * (userId, requestId) index, so a retry that outlives the idempotency record
 * (or races it) still returns the original vote instead of charging again.
 */
export async function createVote(
	actor: Actor,
	input: VoteInput,
	requestId?: string
) {
	const options = cleanOptions(input.options);
	if (!input.title.trim() || options.length === 0) {
		throw new WorkshopError(
			422,
			"MISSING_FIELDS",
			"A question and at least one option are required"
		);
	}
	const userId = toObjectId(actor.id);
	if (requestId) {
		const existing = await VoteModel.findOne({ requestId, userId }).lean();
		if (existing) {
			return { id: String(existing._id), replayed: true };
		}
	}
	const rewards = rewardsFor(actor, input) ?? { maxReward: 0, minReward: 0 };
	const quiz = newQuiz(actor, input, { endsAt: input.endsAt, options });
	let voteId: ObjectId;
	try {
		voteId = await withTransaction(async (session) => {
			await consumeVotingTickets(userId, 1, session);
			const [vote] = await VoteModel.create(
				[
					{
						allowMultiple: input.allowMultiple,
						allowVotingTickets: input.allowVotingTickets,
						banner: input.banner,
						category: input.category ?? "none",
						description: input.description,
						endsAt: input.endsAt,
						official: isModerator(actor.role) && Boolean(input.official),
						requestId,
						steamId: actor.steamId ?? undefined,
						tags: normalizeTags(input.tags),
						title: input.title.trim(),
						userId,
						...rewards,
					},
				],
				{ session }
			);
			if (!vote) {
				throw new Error("vote insert failed");
			}
			await VoteOptionModel.insertMany(
				options.map((text, position) => ({ position, text, voteId: vote._id })),
				{ session }
			);
			await saveQuiz(vote._id, actor, quiz, session);
			await announceLater("vote", vote._id, session);
			return vote._id;
		});
	} catch (error) {
		if (requestId && isDuplicateKey(error)) {
			const existing = await VoteModel.findOne({ requestId, userId }).lean();
			if (existing) {
				return { id: String(existing._id), replayed: true };
			}
		}
		throw error;
	}
	postVote("new", {
		_id: voteId,
		description: input.description,
		title: input.title,
	});
	return { id: String(voteId), replayed: false };
}

/** PATCH /votes/:id — legacy vote_edit.php "update". */
export async function updateVote(actor: Actor, id: string, input: VoteInput) {
	const vote = await findVisibleVote(id, actor);
	if (!canEditVote(vote, actor)) {
		throw forbiddenError();
	}
	if (!input.title.trim()) {
		throw new WorkshopError(422, "MISSING_FIELDS", "A question is required");
	}
	const options = cleanOptions(input.options);
	await withTransaction(async (session) => {
		const responses = await VoteResultModel.countDocuments(
			{ voteId: vote._id },
			{ session }
		);
		if (responses === 0 && options.length === 0) {
			throw new WorkshopError(
				422,
				"MISSING_FIELDS",
				"At least one option is required"
			);
		}
		// With bets on, the vote keeps its options and its end (#397).
		const betsEndAt = await keepBetTerms(
			vote._id,
			input,
			responses === 0 ? options : null,
			session
		);
		const endsAt = betsEndAt ?? input.endsAt;
		const quiz = await editedQuiz(
			vote._id,
			actor,
			input,
			{ endsAt, options, responses },
			session
		);
		const set: Record<string, unknown> = {
			allowMultiple: input.allowMultiple,
			allowVotingTickets: input.allowVotingTickets,
			banner: input.banner,
			description: input.description,
			endsAt: quiz?.endsAt ?? endsAt,
			tags: normalizeTags(input.tags),
			title: input.title.trim(),
		};
		if (input.category) {
			set.category = input.category;
		}
		// Legacy bug fixed: non-mods no longer un-feature, non-master edits keep rewards.
		if (isModerator(actor.role)) {
			set.official = Boolean(input.official);
		}
		const rewards = rewardsFor(actor, input);
		if (rewards) {
			Object.assign(set, rewards);
		}
		const replaced = responses === 0 && !betsEndAt;
		await logVoteEdit(actor, vote, set, replaced ? options : null, session);
		await VoteModel.updateOne({ _id: vote._id }, { $set: set }, { session });
		if (replaced) {
			await VoteOptionModel.deleteMany({ voteId: vote._id }, { session });
			await VoteOptionModel.insertMany(
				options.map((text, position) => ({ position, text, voteId: vote._id })),
				{ session }
			);
		}
		await saveQuiz(vote._id, actor, quiz, session);
	});
	return { id: String(vote._id) };
}

/** DELETE /votes/:id — soft delete (optionally the whole recurring series). */
export async function deleteVote(
	actor: Actor,
	id: string,
	reason: string,
	all: boolean
) {
	const vote = await findVisibleVote(id, actor);
	if (!canEditVote(vote, actor)) {
		throw forbiddenError();
	}
	const series = await withTransaction(async (session) => {
		const now = new Date();
		const { modifiedCount } = await VoteModel.updateOne(
			{ _id: vote._id, deleted: { $ne: true } },
			{ $set: { deleted: true, remarks: reason } },
			{ session }
		);
		if (modifiedCount === 1) {
			const about = { label: `Your vote "${vote.title}"`, userId: vote.userId };
			await tellRemoved(actor, "vote", about, reason, session);
		}
		await endVoteBets(vote._id, now, session, "deleted");
		await endQuiz(vote._id, now, session, "deleted");
		const why = ` (${all ? "whole series; " : ""}reason: ${reason || "none"})`;
		await logIfStaff(actor, "deleted vote", vote, why, session);
		if (!all) {
			return 0;
		}
		const children = await VoteModel.find({ parentId: vote._id }, { _id: 1 })
			.session(session)
			.lean();
		const res = await VoteModel.updateMany(
			{ parentId: vote._id },
			{ $set: { deleted: true } },
			{ session }
		);
		for (const { _id } of children) {
			// biome-ignore lint/performance/noAwaitInLoops: one session, one write at a time
			await endVoteBets(_id, now, session, "deleted");
			await endQuiz(_id, now, session, "deleted");
		}
		return res.modifiedCount;
	});
	await withdrawThing("vote_accepted", vote.userId, String(vote._id));
	return { deleted: 1 + series };
}

/** POST /votes/:id/close — owner (while it is open) → closed; mod → closed_mod + notify. */
export async function closeVote(actor: Actor, id: string, reason: string) {
	const vote = await findVisibleVote(id, actor);
	const mod = isModerator(actor.role);
	const owner = String(vote.userId) === actor.id;
	if (!(mod || (owner && ownerMayClose(vote.result)))) {
		throw forbiddenError();
	}
	const result: ReviewResult = mod ? "closed_mod" : "closed";
	const changed = await withTransaction(async (session) => {
		const { modifiedCount } = await VoteModel.updateOne(
			{
				_id: vote._id,
				// Staff may decide on it while its owner closes it.
				...(mod ? {} : { result: vote.result }),
				$or: [{ result: { $ne: result } }, { remarks: { $ne: reason } }],
			},
			{ $set: { remarks: reason, result } },
			{ session }
		);
		if (modifiedCount === 1) {
			const why = ` (${vote.result ?? "pending"} -> ${result}; reason: ${reason || "none"})`;
			await logIfStaff(actor, "closed vote", vote, why, session);
		} else if (!mod) {
			throw forbiddenError();
		}
		await endVoteBets(vote._id, new Date(), session, "closed");
		await endQuiz(vote._id, new Date(), session, "closed");
		return modifiedCount === 1;
	});
	if (mod) {
		await withdrawThing("vote_accepted", vote.userId, String(vote._id));
	}
	// The same close sent twice tells the player once.
	if (mod && changed) {
		await notifyUser(vote.userId, {
			message: `Vote #${vote.legacyId ?? vote._id} "${vote.title}" has been closed by a moderator. (Reason: ${reason})`,
			payload: {
				href: `/forum/votes/${vote._id}`,
				voteId: String(vote._id),
			},
			title: "Vote Closed",
			type: "vote.closed",
		});
		postVote("closed", vote);
	}
	return { result };
}

/** POST /votes/:id/accept — moderators. */
export async function acceptVote(actor: Actor, id: string) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const vote = await findVisibleVote(id, actor);
	const changed = await withTransaction(async (session) => {
		const { modifiedCount } = await VoteModel.updateOne(
			{ _id: vote._id, result: { $ne: "accepted" } },
			{ $set: { result: "accepted" } },
			{ session }
		);
		// An accepted vote takes no more ballots, so its bets end too.
		await endVoteBets(vote._id, new Date(), session, "closed");
		await endQuiz(vote._id, new Date(), session, "closed");
		if (modifiedCount === 1) {
			const about = { id: String(vote._id), name: vote.title };
			await shareThings("vote_accepted", vote.userId, [about], { session });
		}
		return modifiedCount === 1;
	});
	// A second press, or a second moderator, tells nobody again.
	if (!changed) {
		return { result: "accepted" as const };
	}
	await notifyUser(vote.userId, {
		message: `Vote #${vote.legacyId ?? vote._id} "${vote.title}" has been reviewed and accepted by a moderator. Thank you for contributing to the community!`,
		payload: { href: `/forum/votes/${vote._id}`, voteId: String(vote._id) },
		title: "Vote Accepted",
		type: "vote.accepted",
	});
	postVote("accepted", vote);
	return { result: "accepted" as const };
}

/**
 * POST /votes/:id/ballots — cast a normal vote (once per user; pays
 * rollPayout(min,max) credits) or a ticket vote (1 ticket per option, no payout).
 */
export async function castVote(
	actor: Actor,
	id: string,
	input: { optionIds: string[]; ticket: boolean }
) {
	const vote = await findVisibleVote(id, actor);
	if (!isVotingOpen(vote)) {
		throw voteClosedError();
	}
	if (input.ticket && !vote.allowVotingTickets) {
		throw new WorkshopError(
			400,
			"TICKETS_NOT_ALLOWED",
			"Voting tickets are not allowed on this vote"
		);
	}
	const validIds = new Set(
		(await VoteOptionModel.find({ voteId: vote._id }, { _id: 1 }).lean()).map(
			(o) => String(o._id)
		)
	);
	let chosen = [...new Set(input.optionIds)].filter((o) => validIds.has(o));
	if (chosen.length !== new Set(input.optionIds).size || chosen.length === 0) {
		throw new WorkshopError(400, "INVALID_OPTION", "Invalid option");
	}
	if (!vote.allowMultiple) {
		chosen = chosen.slice(0, 1);
	}
	const userId = toObjectId(actor.id);
	try {
		return await withTransaction(async (session) => {
			const now = new Date();
			// Again here: a ballot that ran a second time can be past the end.
			if (!isVotingOpen(vote, now.getTime())) {
				throw voteClosedError();
			}
			if (input.ticket) {
				await consumeVotingTickets(userId, chosen.length, session);
				await VoteResultModel.insertMany(
					chosen.map((optionId) => ({
						createdAt: now,
						optionId: new mongoose.Types.ObjectId(optionId),
						reward: 0,
						steamId: actor.steamId ?? undefined,
						userId,
						voteId: vote._id,
						votingTicket: true,
					})),
					{ session }
				);
				return { payout: 0, ticket: true };
			}
			if (!(await countQuizBallot(vote._id, now, session))) {
				throw voteClosedError();
			}
			const already = await VoteResultModel.exists({
				userId,
				voteId: vote._id,
				votingTicket: false,
			}).session(session);
			if (already) {
				throw alreadyVotedError();
			}
			const payout = rollPayout(vote.minReward ?? 0, vote.maxReward ?? 0);
			await VoteResultModel.insertMany(
				chosen.map((optionId, ballotIndex) => ({
					ballotIndex,
					createdAt: now,
					optionId: new mongoose.Types.ObjectId(optionId),
					reward: payout,
					steamId: actor.steamId ?? undefined,
					userId,
					voteId: vote._id,
					votingTicket: false,
				})),
				{ session }
			);
			await countBallot(vote._id, session);
			if (payout > 0) {
				await credit(userId, "credits", payout, {
					reason: "vote.payout",
					ref: { id: vote._id, type: "Vote" },
					session,
				});
			}
			return { payout, ticket: false };
		});
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw alreadyVotedError(error);
		}
		throw error;
	}
}
