/// <reference types="bun" />
// The balance that was read around a bet, and the lists of rounds after it
// (#6528).
import { afterEach, expect, test } from "bun:test";
import type {
	PlaceSlideBetInput,
	PlinkoRound,
	SlideRound,
	SlideView,
} from "@hype/contracts/solo";
import {
	QueryClient,
	QueryClientProvider,
	QueryObserver,
} from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { shownBalance } from "@/lib/held-coins";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { soloKey, useHeldRounds, useSoloAction, viewKey } from "./use-solo";

const BASE = {
	coins: 10,
	createdAt: "2026-12-29T12:00:00.000Z",
	hash: "",
	number: 7,
	publicSeed: "",
	settledAt: "2026-12-29T12:00:01.000Z",
	status: "settled",
	table: "scrap",
} as const;
const BALL: PlinkoRound = {
	...BASE,
	multiplier: 16_900,
	path: [],
	payout: 1690,
	risk: "high",
	slot: 0,
};
const SLIDE: SlideRound = { ...BASE, payout: 0, result: 132, target: 200 };

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const useSlideBet = () =>
	useSoloAction<PlaceSlideBetInput, SlideRound>({
		game: "slide",
		onDone: () => undefined,
		path: "bets",
		wasDone: () => false,
	});

/** What a hook gives a page. */
function open<T>(client: QueryClient, useIt: () => T): T {
	const got: T[] = [];
	const Page = (): ReactNode => {
		got.push(useIt());
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	return got[0] as T;
}

test("a balance from before a bet does not come in after its answer", async () => {
	const client = new QueryClient();
	const answers: ((balance: number) => void)[] = [];
	const answer = async (read: number, balance: number) => {
		answers[read]?.(balance);
		await new Promise((resolve) => setTimeout(resolve, 5));
	};
	const leave = new QueryObserver<number>(client, {
		queryFn: () =>
			new Promise<number>((resolve) => {
				answers.push(resolve);
			}),
		queryKey: ME_QUERY_KEY,
		retry: false,
	}).subscribe(() => undefined);
	await answer(0, 5000);
	const { hold, land } = open(client, useHeldRounds<PlinkoRound>);

	// The ball before lands, so the balance is read while the next bet is sent.
	client.invalidateQueries({ queryKey: ME_QUERY_KEY });
	expect(answers).toHaveLength(2);
	const answeredAt = Date.now();
	hold(BALL);
	expect(answers).toHaveLength(3);

	const shown = () =>
		shownBalance({
			balance: client.getQueryData<number>(ME_QUERY_KEY) ?? 0,
			held: [{ answeredAt, landed: false, round: BALL }],
			readAt: client.getQueryState(ME_QUERY_KEY)?.dataUpdatedAt ?? 0,
			waiting: 0,
		});
	await answer(1, 5000);
	expect(shown()).toBe(4990);
	await answer(2, 5000 - BALL.coins + BALL.payout);
	expect(shown()).toBe(4990);

	// Ends the timer of the ball.
	land(BALL.number);
	leave();
	client.clear();
});

test("the lists of rounds are read again after a bet", async () => {
	const client = new QueryClient();
	const view: SlideView = { last: [SLIDE], next: null, open: null };
	const lists = ["mine", "history"].map((of) => [...soloKey("slide"), of]);
	for (const key of lists) {
		client.setQueryData(key, { pageParams: [undefined], pages: [] });
	}
	globalThis.fetch = (() =>
		Promise.resolve(Response.json(view))) as unknown as typeof fetch;

	const bet = open(client, useSlideBet);
	await bet.mutateAsync({ coins: 10, round: 7, table: "scrap", target: 200 });

	for (const key of lists) {
		expect(client.getQueryState(key)?.isInvalidated).toBe(true);
	}
	expect(client.getQueryData<SlideView>(viewKey("slide"))).toEqual(view);
	expect(client.getQueryState(viewKey("slide"))?.isInvalidated).toBe(false);
	client.clear();
});
