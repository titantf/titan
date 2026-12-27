/// <reference types="bun" />
// The board of votes shows a ballot that was cast on the vote's own page since
// the server drew the board.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import type { VoteCard, VoteDetail } from "./types";
import { withOwnBallot } from "./use-own-ballot";
import { workshopDetailQuery } from "./use-workshop-detail";
import { VoteCard as Card } from "./vote-card";

const ID = "65f000000000000000000001";

const CARD: VoteCard = {
	allowMultiple: false,
	allowVotingTickets: false,
	banner: "",
	category: "none",
	createdAt: "2026-01-01T00:00:00.000Z",
	deleted: false,
	distribution: null,
	endsAt: null,
	expired: false,
	id: ID,
	maxReward: 0,
	minReward: 0,
	official: false,
	quiz: null,
	responded: false,
	result: "pending",
	statusLabel: "In progress",
	tags: [],
	title: "Should payload maps get a second round?",
	views: 10,
	votes: 3,
	votingTickets: 0,
};

const row = (optionId: string, percentage: number) => ({
	count: percentage / 25,
	optionId,
	percentage,
	text: `Option ${optionId}`,
	ticketCount: 0,
	winner: false,
});

/** Only what the card reads of the vote's page. */
const detail = (responded: boolean, votes: number) =>
	({
		me: { responded },
		results: responded ? [row("a", 75), row("b", 0), row("c", 25)] : null,
		stats: { uniqueVoters: votes, views: 11, votes, votingTickets: 1 },
	}) as VoteDetail;

test("a ballot cast since then is on the card, with its numbers", () => {
	const shown = withOwnBallot(CARD, detail(true, 4));
	expect(shown.responded).toBe(true);
	expect(shown.votes).toBe(4);
	expect(shown.votingTickets).toBe(1);
	expect(shown.distribution?.map(({ optionId }) => optionId)).toEqual([
		"a",
		"c",
	]);
});

test("a card stays as it is without a ballot, or when it is newer", () => {
	expect(withOwnBallot(CARD, undefined)).toBe(CARD);
	expect(withOwnBallot(CARD, detail(false, 9))).toBe(CARD);
	const newer = { ...CARD, responded: true, votes: 8 };
	expect(withOwnBallot(newer, detail(true, 4))).toBe(newer);
});

test("the board reads the vote's page from the cache", () => {
	const drawn = (cache: QueryClient) =>
		renderToStaticMarkup(
			<QueryClientProvider client={cache}>
				<Card vote={CARD} />
			</QueryClientProvider>
		);
	expect(drawn(new QueryClient())).not.toContain("You voted");

	const client = new QueryClient();
	const { queryKey } = workshopDetailQuery<VoteDetail>({
		id: ID,
		kind: "vote",
		path: `/api/workshop/votes/${ID}`,
		userId: null,
	});
	client.setQueryData(queryKey, detail(true, 4));
	expect(drawn(client)).toContain("You voted");
});
