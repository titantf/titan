/// <reference types="bun" />
// A vote that staff accepted or somebody closed takes no more ballots: its card
// and its page do not say that it still ends on its end date.
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ReviewResult, VoteCard, VoteDetail } from "./types";
import { VoteCard as Card } from "./vote-card";
import { VoteHeader } from "./vote-header";

const DAY_MS = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
const ENDS_LATER = "Ends in";

const card = (result: ReviewResult): VoteCard => ({
	allowMultiple: false,
	allowVotingTickets: false,
	banner: "",
	category: "none",
	createdAt: at(-2),
	deleted: false,
	distribution: null,
	endsAt: at(5),
	expired: false,
	id: "65f000000000000000000001",
	maxReward: 0,
	minReward: 0,
	official: false,
	quiz: null,
	responded: false,
	result,
	statusLabel: "",
	tags: [],
	title: "Should payload maps get a second round?",
	views: 10,
	votes: 3,
	votingTickets: 0,
});

/** Only what the head of the vote's page reads. */
const detail = (result: ReviewResult) =>
	({
		bets: null,
		expired: false,
		permissions: {
			canAccept: false,
			canClose: false,
			canEdit: false,
			canSetBets: false,
		},
		vote: { ...card(result), remarks: "" },
	}) as unknown as VoteDetail;

const html = (node: ReactNode) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
	);
const head = (result: ReviewResult) =>
	html(<VoteHeader detail={detail(result)} onChanged={() => undefined} />);

describe("a vote before its end date", () => {
	for (const result of ["accepted", "closed", "closed_mod"] as const) {
		test(`says no end date once it is ${result}`, () => {
			const small = html(<Card vote={card(result)} />);
			expect(small).toContain("Asked");
			expect(small).not.toContain(ENDS_LATER);
			const page = head(result);
			expect(page).toContain("Voting closed");
			expect(page).not.toContain(ENDS_LATER);
		});
	}

	test("says when it ends while it is open", () => {
		expect(html(<Card vote={card("pending")} />)).toContain(ENDS_LATER);
		expect(head("pending")).toContain(ENDS_LATER);
	});
});
