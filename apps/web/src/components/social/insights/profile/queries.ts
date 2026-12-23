"use client";

// The Insights page (#924): its queries, and its state in the address.
import {
	INSIGHT_POST_KINDS,
	INSIGHT_POST_SORTS,
	type InsightPostKind,
	type InsightPostSort,
	type InsightPosts,
	PROFILE_INSIGHT_RANGES,
	type ProfileInsightRange,
	type ProfileInsights,
} from "@hype/contracts/profile-insights";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";

import { api } from "@/lib/api-client";

import type { InsightMetricKey } from "./insight-days";

const PATH = "/api/social/insights";
const STALE_MS = 60_000;
const METRICS: InsightMetricKey[] = [
	"views",
	"viewers",
	"netFollowers",
	"interactions",
];

const pick = <T extends string>(
	values: readonly T[],
	value: string | null,
	fallback: T
): T => values.find((known) => known === value) ?? fallback;

/** What the page shows, as its address says it. */
export interface InsightsState {
	kind: InsightPostKind;
	metric: InsightMetricKey;
	/** Staff only: the player whose numbers are open. */
	player: string | undefined;
	/** The open post or reply; null: the overview. */
	post: string | null;
	q: string;
	range: ProfileInsightRange;
	sort: InsightPostSort;
}

export function useInsightsState(): InsightsState {
	const params = useSearchParams();
	return {
		kind: pick(INSIGHT_POST_KINDS, params.get("kind"), "posts"),
		metric: pick(METRICS, params.get("metric"), "views"),
		player: params.get("player") ?? undefined,
		post: params.get("post"),
		q: params.get("q") ?? "",
		range: pick(PROFILE_INSIGHT_RANGES, params.get("range"), "30d"),
		sort: pick(INSIGHT_POST_SORTS, params.get("sort"), "latest"),
	};
}

/** The page's address with these parts changed; null or "": left out. */
export function insightsUrl(
	next: Partial<Record<keyof InsightsState, string | null>>,
	search: string
): string {
	const params = new URLSearchParams(search);
	for (const [key, value] of Object.entries(next)) {
		if (value) {
			params.set(key, value);
		} else {
			params.delete(key);
		}
	}
	const query = params.toString();
	return query ? `/insights?${query}` : "/insights";
}

/** A filter: changes the address in place. */
export function replaceInsights(
	next: Partial<Record<keyof InsightsState, string | null>>
): void {
	window.history.replaceState(
		null,
		"",
		insightsUrl(next, window.location.search)
	);
}

/** Opens a post or the overview: Back returns to the one before. */
export function openInsights(post: string | null): void {
	window.history.pushState(
		null,
		"",
		insightsUrl({ post }, window.location.search)
	);
}

export function useProfileInsights(
	range: ProfileInsightRange,
	player: string | undefined
) {
	return useQuery({
		placeholderData: (previous) => previous,
		queryFn: () => api.get<ProfileInsights>(PATH, { player, range }),
		queryKey: ["social", "insights", "profile", player ?? "me", range],
		staleTime: STALE_MS,
	});
}

export function useInsightPosts({
	kind,
	player,
	q,
	sort,
}: Pick<InsightsState, "kind" | "player" | "q" | "sort">) {
	return useInfiniteQuery({
		getNextPageParam: (last: InsightPosts) => last.nextPage ?? undefined,
		initialPageParam: 1,
		placeholderData: (previous) => previous,
		queryFn: ({ pageParam }) =>
			api.get<InsightPosts>(`${PATH}/posts`, {
				kind,
				page: pageParam,
				player,
				q: q || undefined,
				sort,
			}),
		queryKey: [
			"social",
			"insights",
			"profile",
			player ?? "me",
			"posts",
			{ kind, q, sort },
		],
		staleTime: STALE_MS,
	});
}

/** One post or reply with its numbers; null: it is gone. */
export function useInsightPost(id: string, player: string | undefined) {
	return useQuery({
		queryFn: async () => {
			const { items } = await api.get<InsightPosts>(`${PATH}/posts`, {
				id,
				player,
			});
			return items[0] ?? null;
		},
		queryKey: ["social", "insights", "profile", player ?? "me", "post", id],
		staleTime: STALE_MS,
	});
}
