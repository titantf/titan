// Community votes in game (#117, game: titan-players/votes_menu.sp): the open
// votes, one vote as the player may see it, and the player's ballot. The rules
// are the website's: its own services read the vote and cast the ballot.
import { VoteModel } from "@hype/db";
import {
	PLAYER_VOTES_MAX,
	type PlayerVoteResponse,
	type PlayerVotesResponse,
	type VoteBallotResponse,
} from "@hype/game-contract";

import { type Actor, forbiddenError } from "../../workshop/common";
import { getVoteDetail, respondedVoteIds } from "../../workshop/vote-queries";
import { voteText } from "../../workshop/vote-rules";
import { castVote } from "../../workshop/votes";
import { checkMotdAccount } from "../core/motd";
import type { ObjectId } from "../core/types";
import { unresolvedVotes } from "./open-votes";
import { stripGameMarkup } from "./util";

/** A player the route found on the calling server. */
interface Voter {
	steamId: string;
	userId: ObjectId;
}

/** Always the role of a player: staff see deleted votes on the website only. */
const actorOf = ({ steamId, userId }: Voter): Actor => ({
	id: String(userId),
	role: "user",
	steamId,
});

/** Every open vote, and whether the player has voted on it. */
export async function playerVotes(
	userId: ObjectId
): Promise<PlayerVotesResponse> {
	const votes = await VoteModel.find({
		$or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }],
		...unresolvedVotes(),
	})
		.sort({ official: -1, createdAt: -1, _id: -1 })
		.limit(PLAYER_VOTES_MAX)
		.select("legacyId official title")
		.lean();
	const voted = await respondedVoteIds(
		votes.map((vote) => vote._id),
		String(userId)
	);
	return {
		items: votes.map((vote) => ({
			featured: Boolean(vote.official),
			id: String(vote._id),
			title: stripGameMarkup(voteText(vote, vote.title), 128),
			voted: voted.has(String(vote._id)),
		})),
	};
}

/** One vote. Results are hidden from the player exactly as on its page. */
export async function playerVote(
	voter: Voter,
	voteId: string
): Promise<PlayerVoteResponse> {
	const { me, options, results, stats, vote, votingOpen } = await getVoteDetail(
		voteId,
		actorOf(voter),
		{ countView: false }
	);
	const mine = new Set(me?.votedFor ?? []);
	const percents = new Map(
		(results ?? []).map((row) => [row.optionId, Math.round(row.percentage)])
	);
	return {
		id: vote.id,
		more: Boolean(vote.description.trim() || vote.banner),
		multiple: vote.allowMultiple,
		open: votingOpen,
		options: options.map(({ id, text }) => ({
			id,
			mine: mine.has(text),
			percent: percents.get(id) ?? 0,
			text: stripGameMarkup(text, 200),
		})),
		results: results !== null,
		title: stripGameMarkup(vote.title, 200),
		voted: me?.responded ?? false,
		voters: stats.uniqueVoters,
	};
}

/**
 * The player's normal ballot. An account that cannot sign in to the website
 * cannot vote from the game either.
 */
export async function castPlayerVote(
	voter: Voter,
	voteId: string,
	optionIds: string[]
): Promise<VoteBallotResponse> {
	const { refusal } = await checkMotdAccount(voter.userId, voter.steamId);
	if (refusal) {
		throw forbiddenError("This account cannot vote");
	}
	const { payout } = await castVote(actorOf(voter), voteId, {
		optionIds,
		ticket: false,
	});
	return { payout, vote: await playerVote(voter, voteId) };
}
