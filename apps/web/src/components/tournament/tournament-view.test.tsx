/// <reference types="bun" />

import { expect, test } from "bun:test";
import type {
	Tournament,
	TournamentRound,
} from "@hype/contracts/tournaments-schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { TournamentView } from "./tournament-view";

const round = (
	name: string,
	day: number,
	patch: Partial<TournamentRound>
): TournamentRound => ({
	advanced: null,
	endsAt: `2026-12-0${day + 1}T12:00:00.000Z`,
	entered: null,
	goal: 20,
	keep: 0,
	name,
	startsAt: `2026-12-0${day}T12:00:00.000Z`,
	state: "upcoming",
	task: "Get 20 kills",
	...patch,
});

const tournament = (patch: Partial<Tournament>): Tournament => ({
	currentRound: null,
	description: "",
	endsAt: "2026-12-02T12:10:00.000Z",
	id: "65f000000000000000000001",
	leaders: [],
	me: null,
	name: "Battle",
	players: 2,
	rewards: [],
	rewardsPaid: true,
	rounds: [
		round("Qualifier", 1, { advanced: 1, entered: 1, state: "done" }),
		round("Semi finals", 2, {}),
		round("Final", 3, {}),
	],
	startsAt: "2026-12-01T12:00:00.000Z",
	status: "ended",
	winner: null,
	...patch,
});

const render = (patch: Partial<Tournament> = {}) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<TournamentView tournament={tournament(patch)} />
		</QueryClientProvider>
	);

test("one that ended early shows its real end and only the rounds it played (#4451)", () => {
	const html = render();
	expect(html).toContain("Dec 2, 2026");
	expect(html).toContain("1. Qualifier");
	expect(html).toContain("1 player played, 1 won");
	expect(html).not.toContain("Semi finals");
	expect(html).not.toContain("Opens later");
});

test("one that has not started lists every round", () => {
	const html = render({ status: "scheduled" });
	expect(html).toContain("3. Final");
	expect(html).toContain("Opens later");
});
