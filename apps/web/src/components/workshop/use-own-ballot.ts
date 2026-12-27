"use client";

import { useQuery } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import type { VoteCard, VoteDetail } from "./types";
import { workshopDetailQuery } from "./use-workshop-detail";

/** As long as someone may take to go back to a page the router still has. */
const KEEP_MS = 30 * 60_000;

/** The options that got votes, as the server puts them on a card. */
const segmentsOf = (results: NonNullable<VoteDetail["results"]>) =>
	results
		.filter(({ percentage }) => percentage > 0)
		.map(({ optionId, percentage, text, winner }) => ({
			optionId,
			percentage,
			text,
			winner,
		}));

/**
 * The card of a vote with what the viewer did on the vote's own page since the
 * list was drawn. A card with more votes in it is the newer one of the two.
 */
export function withOwnBallot(
	card: VoteCard,
	detail: VoteDetail | undefined
): VoteCard {
	if (!detail?.me?.responded || detail.stats.votes < card.votes) {
		return card;
	}
	return {
		...card,
		distribution: detail.results
			? segmentsOf(detail.results)
			: card.distribution,
		responded: true,
		votes: detail.stats.votes,
		votingTickets: detail.stats.votingTickets,
	};
}

/**
 * The server draws the board of votes once: behind the dialog of a vote, and on
 * Back, it is as it was before the ballot. The vote's page has the new numbers
 * in the query cache; this only reads them there and asks for nothing.
 */
export function useOwnBallot(card: VoteCard): VoteCard {
	const { data: me } = useMe();
	const { data } = useQuery({
		...workshopDetailQuery<VoteDetail>({
			id: card.id,
			kind: "vote",
			path: `/api/workshop/votes/${card.id}`,
			userId: me?.user.id ?? null,
		}),
		enabled: false,
		gcTime: KEEP_MS,
	});
	return withOwnBallot(card, data);
}
