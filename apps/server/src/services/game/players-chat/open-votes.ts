// Community votes that are open now, for the chat line of titan-players
// (#401, game: titan-players/votes_ad.sp): the featured ones first, then the
// newest. The whole board is on the website (services/workshop/vote-queries.ts).
import { REVIEW_RESULTS, VoteModel } from "@hype/db";
import type { OpenVotesResponse } from "@hype/game-contract";

import { cached } from "../../stats/cache";
import { isResolved, voteText } from "../../workshop/vote-rules";
import { DAY_MS, stripGameMarkup } from "./util";

/** The chat line takes them in turn, so a few are enough. */
const VOTES_MAX = 5;
/**
 * A vote without an end stays open for years. It is told this long after it
 * was opened; a featured one is told until staff close it.
 */
const ENDLESS_DAYS = 90;

/** The rule of `isVotingOpen` (vote-rules.ts) as a query, without the end. */
export const unresolvedVotes = () => ({
	deleted: { $in: [false, null] },
	result: { $nin: REVIEW_RESULTS.filter((result) => isResolved(result)) },
});

export const openVotes = (): Promise<OpenVotesResponse> =>
	cached("game:votes:open", 60_000, async () => {
		const now = Date.now();
		const rows = await VoteModel.find({
			$or: [
				{ endsAt: { $gt: new Date(now) } },
				{ endsAt: null, official: true },
				{
					createdAt: { $gt: new Date(now - ENDLESS_DAYS * DAY_MS) },
					endsAt: null,
				},
			],
			...unresolvedVotes(),
		})
			.sort({ official: -1, createdAt: -1, _id: -1 })
			.limit(VOTES_MAX)
			.select("legacyId official title")
			.lean();
		return {
			items: rows.map((vote) => ({
				featured: Boolean(vote.official),
				id: String(vote._id),
				title: stripGameMarkup(voteText(vote, vote.title), 128),
			})),
		};
	});
