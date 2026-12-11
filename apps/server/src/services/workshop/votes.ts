// Community votes — writes (legacy external/events/src/html/vote*.php):
// create (costs a voting ticket), edit, delete, close/accept and ballots
// (normal ballots pay a random credit reward; ticket ballots cost tickets).
// Reads live in ./vote-queries, pure rules in ./vote-rules.
import type { ReviewResult } from "@hype/db";
import {
	mongoose,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import type { Actor, ObjectId } from "./common";
import {
	forbiddenError,
	isDuplicateKey,
	isMaster,
	isModerator,
	normalizeTags,
	notifyUser,
	postDiscord,
	siteUrl,
	toObjectId,
	WorkshopError,
} from "./common";
import { consumeVotingTickets } from "./tickets";
import { canEditVote, findVisibleVote } from "./vote-queries";
import { isVotingOpen, rollPayout } from "./vote-rules";

/* --------------------------------- writes --------------------------------- */

export interface VoteInput {
	allowMultiple: boolean;
	allowVotingTickets: boolean;
	banner: string;
	description: string;
	/** null = no end. */
	endsAt: Date | null;
	/** Cents; honoured only for root ("master"). */
	maxReward?: number;
	minReward?: number;
	/** Honoured only for moderators. */
	official?: boolean;
	options: string[];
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
	await postDiscord(`New Vote ${siteUrl(`/votes/${voteId}`)}`);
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
		const set: Record<string, unknown> = {
			allowMultiple: input.allowMultiple,
			allowVotingTickets: input.allowVotingTickets,
			banner: input.banner,
			description: input.description,
			endsAt: input.endsAt,
			tags: normalizeTags(input.tags),
			title: input.title.trim(),
		};
		// Legacy bug fixed: non-mods no longer un-feature, non-master edits keep rewards.
		if (isModerator(actor.role)) {
			set.official = Boolean(input.official);
		}
		const rewards = rewardsFor(actor, input);
		if (rewards) {
			Object.assign(set, rewards);
		}
		await VoteModel.updateOne({ _id: vote._id }, { $set: set }, { session });
		if (responses === 0) {
			await VoteOptionModel.deleteMany({ voteId: vote._id }, { session });
			await VoteOptionModel.insertMany(
				options.map((text, position) => ({ position, text, voteId: vote._id })),
				{ session }
			);
		}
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
	await VoteModel.updateOne(
		{ _id: vote._id },
		{ $set: { deleted: true, remarks: reason } }
	);
	let series = 0;
	if (all) {
		const res = await VoteModel.updateMany(
			{ parentId: vote._id },
			{ $set: { deleted: true } }
		);
		series = res.modifiedCount;
	}
	return { deleted: 1 + series };
}

/** POST /votes/:id/close — owner (unless accepted) → closed; mod → closed_mod + notify. */
export async function closeVote(actor: Actor, id: string, reason: string) {
	const vote = await findVisibleVote(id, actor);
	const mod = isModerator(actor.role);
	const owner = String(vote.userId) === actor.id;
	if (!(mod || (owner && vote.result !== "accepted"))) {
		throw forbiddenError();
	}
	const result: ReviewResult = mod ? "closed_mod" : "closed";
	await VoteModel.updateOne(
		{ _id: vote._id },
		{ $set: { remarks: reason, result } }
	);
	if (mod) {
		await notifyUser(vote.userId, {
			message: `Vote #${vote.legacyId ?? vote._id} "${vote.title}" has been closed by a moderator. (Reason: ${reason})`,
			payload: { href: `/votes/${vote._id}`, voteId: String(vote._id) },
			title: "Vote Closed",
			type: "vote.closed",
		});
		await postDiscord(`Vote Closed ${siteUrl(`/votes/${vote._id}`)}`);
	}
	return { result };
}

/** POST /votes/:id/accept — moderators. */
export async function acceptVote(actor: Actor, id: string) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const vote = await findVisibleVote(id, actor);
	await VoteModel.updateOne(
		{ _id: vote._id },
		{ $set: { result: "accepted" } }
	);
	await notifyUser(vote.userId, {
		message: `Vote #${vote.legacyId ?? vote._id} "${vote.title}" has been reviewed and accepted by a moderator. Thank you for contributing to the community!`,
		payload: { href: `/votes/${vote._id}`, voteId: String(vote._id) },
		title: "Vote Accepted",
		type: "vote.accepted",
	});
	await postDiscord(`Vote Accepted ${siteUrl(`/votes/${vote._id}`)}`);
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
		throw new WorkshopError(409, "VOTE_CLOSED", "This vote is closed");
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
