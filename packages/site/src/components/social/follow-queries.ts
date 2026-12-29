"use client";

// Queries and the mutation behind the follow button, the "Follows you" badge,
// the follower counts and the lists. Each player has one cache entry, so every
// place that shows them agrees after a follow.
import type {
	FollowCounts,
	FollowListEntry,
	FollowListKind,
	FollowListPage,
	FollowStatus,
} from "@hype/contracts/follows";
import {
	type QueryClient,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { followVia } from "./post-view-via";

import type { AuthorSummary } from "./types";

/**
 * The two directions of a follow between the viewer and a player, and the bell
 * for new posts (#5094), which the rows of a list do not know.
 */
export type FollowLink = Pick<FollowStatus, "followedBy" | "following"> &
	Partial<Pick<FollowStatus, "notifyPosts">>;
export type FollowRow = FollowListEntry<AuthorSummary>;

const ROOT = ["social", "follows"] as const;
/** Feed queries (`feedKey`): ["social", "feed", author, scope, filter]. */
const FEED = ["social", "feed"] as const;
/** The feed of who the viewer follows: its page, or Recent filtered to it. */
const isFollowingFeed = ([, , , scope, filter]: readonly unknown[]) =>
	scope === "following" ||
	(scope === "all" && String(filter).includes("from=following"));

export const followKeys = {
	counts: (steamId: string) => [...ROOT, "counts", steamId] as const,
	/** The friend state with a player: friends, or who asked whom (#149). */
	friend: (steamId: string) => [...ROOT, "friend", steamId] as const,
	/** A player's friends list. Under `lists`, so it ages with them. */
	friends: (steamId: string) => [...ROOT, "list", steamId, "friends"] as const,
	list: (steamId: string, kind: FollowListKind) =>
		[...ROOT, "list", steamId, kind] as const,
	lists: [...ROOT, "list"] as const,
	/** The viewer's open friend requests, received and sent. */
	requests: [...ROOT, "requests"] as const,
	/** The follow or unfollow that is on its way for a player. */
	set: (steamId: string) => [...ROOT, "set", steamId] as const,
	status: (steamId: string) => [...ROOT, "status", steamId] as const,
};

/** How long a follow state or a count line counts as fresh. */
export const STATUS_FRESH_MS = 30_000;

/**
 * Changes of the follow with one player are sent one after the other. The bell
 * is saved with `following: true`, so one that arrived after an unfollow would
 * follow again.
 */
export const followTurn = (steamId: string) => ({
	id: followKeys.set(steamId).join("/"),
});

/** A list row's state, with the bell this player's entry has already. */
export const withKnownBell = (
	link: FollowLink,
	known: FollowLink | undefined
): FollowLink =>
	link.following && known?.following
		? { ...link, notifyPosts: known.notifyPosts }
		: link;

/**
 * Puts each list row's state into that player's entry, which the row's button
 * and badge read. A follow that is on its way keeps its own.
 */
export function seedFollowLinks(queryClient: QueryClient, rows: FollowRow[]) {
	for (const row of rows) {
		const id = row.player.steamId;
		if (queryClient.isMutating({ mutationKey: followKeys.set(id) }) === 0) {
			const link = { followedBy: row.followsYou, following: row.following };
			queryClient.setQueryData<FollowLink>(followKeys.status(id), (known) =>
				withKnownBell(link, known)
			);
		}
	}
}

/** What to load again after a follow between the viewer and a player changed. */
export function refreshAfterFollow(
	queryClient: QueryClient,
	steamId: string,
	viewer: string | null
) {
	// Their follower count, my following count and my Following feed changed.
	for (const id of [steamId, viewer]) {
		if (id) {
			queryClient.invalidateQueries({ queryKey: followKeys.counts(id) });
		}
	}
	// A follow can answer a friend request, and an unfollow ends one (#149).
	queryClient.invalidateQueries({ queryKey: followKeys.friend(steamId) });
	queryClient.invalidateQueries({ queryKey: followKeys.requests });
	// Lists are only marked old: an open list keeps the row, so a wrong
	// tap can be undone, and loads again the next time it opens.
	queryClient.invalidateQueries({
		queryKey: followKeys.lists,
		refetchType: "none",
	});
	queryClient.invalidateQueries({
		predicate: (query) => isFollowingFeed(query.queryKey),
		queryKey: FEED,
	});
	// For You is only marked old: it must not reorder while it is read.
	queryClient.invalidateQueries({
		predicate: (query) => query.queryKey[3] === "foryou",
		queryKey: FEED,
		refetchType: "none",
	});
}

/** The viewer's SteamID64, or null when signed out. */
export function useViewerSteamId(): string | null {
	return useMe().data?.user.steamId ?? null;
}

/**
 * Whether the viewer follows `steamId` and is followed by them. Off when
 * signed out and on your own profile. `seed` is what a list row already knows:
 * a seeded row never asks, because its list keeps this entry up to date
 * (`useFollowList`), so opening a list is one request, not one per row.
 */
export function useFollowLink(steamId: string, seed?: FollowLink) {
	const viewer = useViewerSteamId();
	return useQuery({
		enabled: Boolean(viewer) && viewer !== steamId && !seed,
		initialData: seed,
		queryFn: () => api.get<FollowLink>(`/api/social/follows/${steamId}`),
		queryKey: followKeys.status(steamId),
		staleTime: STATUS_FRESH_MS,
	});
}

export function useFollowCounts(steamId: string, initial?: FollowCounts) {
	return useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<FollowCounts>(`/api/social/follows/${steamId}/counts`),
		queryKey: followKeys.counts(steamId),
		staleTime: STATUS_FRESH_MS,
	});
}

export function useFollowList(
	steamId: string,
	kind: FollowListKind,
	enabled: boolean
) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	return useInfiniteQuery({
		enabled,
		getNextPageParam: (last: FollowListPage<AuthorSummary>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: async ({ pageParam }) => {
			const page = await api.get<FollowListPage<AuthorSummary>>(
				`/api/social/follows/${steamId}/${kind}`,
				{ cursor: pageParam }
			);
			seedFollowLinks(queryClient, viewer ? page.items : []);
			return page;
		},
		queryKey: followKeys.list(steamId, kind),
	});
}

/**
 * Follow or unfollow. The PUT carries the target state, so a retry can never
 * flip it back. The button changes at once and goes back if the server says no.
 */
export function useSetFollow(steamId: string) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	const key = followKeys.status(steamId);
	return useMutation<
		FollowLink,
		Error,
		boolean,
		{ before: FollowLink | undefined }
	>({
		mutationFn: (following) =>
			api.put<FollowLink>(`/api/social/follows/${steamId}`, {
				following,
				// Counted as a follow from that post in its insights (#790).
				...(following ? followVia(steamId) : {}),
			}),
		mutationKey: followKeys.set(steamId),
		onError: (error, _following, context) => {
			queryClient.setQueryData(key, context?.before);
			toast.error(
				error instanceof ApiError
					? error.message
					: "Could not follow. Try again."
			);
		},
		onMutate: async (following) => {
			await queryClient.cancelQueries({ queryKey: key });
			const before = queryClient.getQueryData<FollowLink>(key);
			queryClient.setQueryData<FollowLink>(key, {
				followedBy: before?.followedBy ?? false,
				following,
				// Off on a new follow, and an unfollow takes it along (#5094).
				notifyPosts: false,
			});
			return { before };
		},
		onSuccess: (next) => {
			queryClient.setQueryData<FollowLink>(key, {
				followedBy: next.followedBy,
				following: next.following,
				notifyPosts: next.notifyPosts,
			});
			refreshAfterFollow(queryClient, steamId, viewer);
		},
		scope: followTurn(steamId),
	});
}
