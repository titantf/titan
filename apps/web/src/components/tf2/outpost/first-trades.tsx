"use client";

import type { CursorPage } from "@hype/contracts/pagination";
import type { Listing } from "@hype/contracts/tf2-trading";
import type { Reputations } from "@hype/contracts/trade-reputation";
import {
	type QueryClient,
	type QueryKey,
	useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { boardKey, type TradePostPage } from "@/components/market/posts/types";
import { tradeScoreKey } from "@/components/trade-reputation/trade-scores";

import { ANY_LOOK } from "./outpost-address";
import { openTradesKey } from "./use-trades";

/** What the page's server read; null for a part that did not answer in time. */
export interface FirstAnswers {
	posts: TradePostPage | null;
	scores: Reputations | null;
	trades: CursorPage<Listing> | null;
}

/** Puts the answers where the lists look for them. */
function keep(client: QueryClient, { posts, scores, trades }: FirstAnswers) {
	const put = (key: QueryKey, data: unknown) => {
		// What the visitor loaded since then stays.
		if (client.getQueryData(key) === undefined) {
			client.setQueryData(key, data);
		}
	};
	if (trades) {
		put(openTradesKey({ ...ANY_LOOK, q: "", side: "any" }), {
			pageParams: [undefined],
			pages: [trades],
		});
	}
	if (posts) {
		put(boardKey({}), { pageParams: [null], pages: [posts] });
	}
	for (const [steamId, score] of Object.entries(scores?.players ?? {})) {
		put(tradeScoreKey(steamId), score);
	}
}

/**
 * The open trades come with the page (#1459): on a slow phone they showed six
 * seconds after it, and each trader's score then pushed the rows down. A part
 * the server did not get is read by the browser, as every other search is.
 */
export function FirstTrades({
	children,
	...answers
}: FirstAnswers & { children: ReactNode }) {
	const client = useQueryClient();
	// Once, and before the lists under it draw.
	useState(() => keep(client, answers));
	return children;
}
