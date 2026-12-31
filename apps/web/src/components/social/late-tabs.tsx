"use client";

// What the tabs of a profile read for themselves on a signed-out first visit
// (lib/profile-visit.ts), once they are near the screen (#4196). On any other
// visit the server read it with the page.
import type { PlayerRunsSummary } from "@hype/contracts/mission-runs";
import type { PlayerMissionTimes } from "@hype/contracts/mission-times";
import { useMediaQuery } from "@hype/ui/hooks/use-media-query";
import { useQuery } from "@tanstack/react-query";

import { PROFILE_READ } from "@/components/social/feed-posts";
import type { FeedPage } from "@/components/social/types";
import { useUsable } from "@/hooks/use-usable";
import { api } from "@/lib/api-client";

import { ActivityFeedChunk, FeedLoading, warmFeed } from "./feed-chunk";
import { useScrolled } from "./use-scrolled";

/** A phone or a small tablet: the side column stands under the open tab. */
const STACKED_TOUCH = "(pointer: coarse) and (max-width: 63.99rem)";

/**
 * Their finished MvM runs added up: `read` with the page, else read here once
 * `wanted`; null until then, or without an answer.
 */
export function useRuns(
	steamId: string,
	read: PlayerRunsSummary | null,
	wanted: boolean
): PlayerRunsSummary | null {
	const { data } = useQuery({
		enabled: wanted && read === null,
		queryFn: () =>
			api.get<PlayerMissionTimes>(`/api/social/profiles/${steamId}/missions`),
		queryKey: ["social", "profile-missions", steamId],
		staleTime: Number.POSITIVE_INFINITY,
	});
	return read ?? data?.runs ?? null;
}

/**
 * The Activity tab with the same first posts the server would have read. When
 * they do not come, the feed asks once more and says what is wrong. They are
 * read from the first scroll on, with the feed's code. On a phone they stand
 * above the side column and must be here before the reader is, who is there
 * faster than a slow phone reads them: so once the page can be used (#5182).
 * The crawlers this waits for (lib/profile-visit.ts) come as computers.
 */
export function LateFeed({
	near,
	steamId,
}: {
	near: boolean;
	steamId: string;
}) {
	const scrolled = useScrolled();
	const usable = useUsable();
	const stacked = useMediaQuery(STACKED_TOUCH);
	const { data, error } = useQuery({
		enabled: near || scrolled || (stacked && usable),
		queryFn: () => {
			warmFeed();
			return api.get<FeedPage>("/api/social/feed", {
				author: steamId,
				limit: PROFILE_READ,
				scope: "all",
			});
		},
		queryKey: ["social", "profile-first-posts", steamId],
		staleTime: Number.POSITIVE_INFINITY,
	});
	return data || error ? (
		<ActivityFeedChunk author={steamId} initial={data} />
	) : (
		<FeedLoading />
	);
}
