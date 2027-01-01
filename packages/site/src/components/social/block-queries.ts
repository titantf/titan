"use client";

// Queries and the mutation behind blocking a player (#216): the profile's
// Block / Unblock, the player menu and the block list in Settings → Privacy.
// Each player has one status entry, so every place agrees after a block.
import type { BlockListPage, BlockStatus } from "@hype/contracts/blocks";
import {
	useInfiniteQuery,
	useIsMutating,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { errorToast } from "@/components/social/feedback";
import {
	type FollowLink,
	followKeys,
	useViewerSteamId,
} from "@/components/social/follow-queries";
import type { AuthorSummary } from "@/components/social/types";
import { api } from "@/lib/api-client";
import {
	GROUP_CHAT_KEY,
	GROUP_CHATS_KEY,
	MESSAGES_KEY,
	NEWS_KEY,
} from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

export type BlockPage = BlockListPage<AuthorSummary>;
export type BlockRow = BlockPage["items"][number];

const ROOT = ["social", "blocks"] as const;
/** Feed queries (`ActivityFeed`): ["social", "feed", author, scope, ...]. */
const FEED = ["social", "feed"] as const;
/** The forum's thread lists (`ThreadFeed`). */
const THREADS = ["forum", "threads"] as const;
/** What the tabs of one profile loaded; empty while the player is blocked. */
const profilePosts = (steamId: string) => [
	[...FEED, steamId],
	["social", "profile-replies", steamId],
	["social", "profile-threads", steamId],
];

export const blockKeys = {
	list: [...ROOT, "list"] as const,
	/** The block or unblock that is on its way for a player. */
	set: (steamId: string) => [...ROOT, "set", steamId] as const,
	status: (steamId: string) => [...ROOT, "status", steamId] as const,
};

/** How long a block state counts as fresh. */
const STATUS_FRESH_MS = 30_000;

/**
 * Whether the viewer blocked `steamId`. Off when signed out and on yourself.
 * A `seeded` row (the block list) never asks: the list fills its entry, so
 * opening the list is one request, not one per row.
 */
export function useBlockStatus(steamId: string, { seeded = false } = {}) {
	const viewer = useViewerSteamId();
	return useQuery({
		enabled: Boolean(viewer) && viewer !== steamId && !seeded,
		queryFn: () => api.get<BlockStatus>(`/api/social/blocks/${steamId}`),
		queryKey: blockKeys.status(steamId),
		staleTime: STATUS_FRESH_MS,
	});
}

/**
 * Whether a profile shows "You blocked them" instead of the player's posts.
 * `initial` is what the server page read. An unblock counts once it is saved:
 * the posts read before that would still come back empty.
 */
export function useBlockedProfile(steamId: string, initial: boolean): boolean {
	const status = useBlockStatus(steamId);
	const saving = useIsMutating({ mutationKey: blockKeys.set(steamId) }) > 0;
	return saving || (status.data?.blocked ?? initial);
}

/** The viewer's block list, newest first, a page at a time. */
export function useBlockList() {
	const queryClient = useQueryClient();
	return useInfiniteQuery({
		getNextPageParam: (last: BlockPage) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: async ({ pageParam }) => {
			const page = await api.get<BlockPage>("/api/social/blocks", {
				cursor: pageParam,
			});
			// Every row is blocked: its Unblock button reads that player's entry.
			for (const { player } of page.items) {
				const id = player.steamId;
				if (queryClient.isMutating({ mutationKey: blockKeys.set(id) }) === 0) {
					queryClient.setQueryData<BlockStatus>(blockKeys.status(id), {
						blocked: true,
						steamId: id,
					});
				}
			}
			return page;
		},
		queryKey: blockKeys.list,
	});
}

/**
 * Block or unblock. The PUT carries the target state, so a retry can never
 * flip it back. The button changes at once and goes back if the server says
 * no. A block also ends the follows both ways, so the follow button, the
 * counts and the feeds catch up.
 */
export function useSetBlock(steamId: string, name?: string) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	const key = blockKeys.status(steamId);
	return useMutation<
		BlockStatus,
		Error,
		boolean,
		{ before: BlockStatus | undefined }
	>({
		mutationFn: (blocked) =>
			api.put<BlockStatus>(`/api/social/blocks/${steamId}`, { blocked }),
		mutationKey: blockKeys.set(steamId),
		onError: (error, blocked, context) => {
			if (context?.before) {
				queryClient.setQueryData(key, context.before);
				// The block may be saved and only its answer lost: read it again.
				queryClient.invalidateQueries({ queryKey: key });
			} else {
				// Nothing was read yet, and setQueryData(undefined) keeps the guess:
				// drop it, so the page shows what the server sent (#6666).
				queryClient.resetQueries({ queryKey: key });
			}
			errorToast(
				error,
				blocked
					? "Could not block. Try again."
					: "Could not unblock. Try again."
			);
		},
		onMutate: async (blocked) => {
			await queryClient.cancelQueries({ queryKey: key });
			const before = queryClient.getQueryData<BlockStatus>(key);
			queryClient.setQueryData<BlockStatus>(key, { blocked, steamId });
			return { before };
		},
		onSuccess: (next) => {
			queryClient.setQueryData<BlockStatus>(key, next);
			const who = name ?? "Player";
			toast.success(next.blocked ? `${who} blocked` : `${who} unblocked`);
			// The list in settings is only marked old: an open list keeps the
			// row, so a wrong tap can be undone there.
			queryClient.invalidateQueries({
				queryKey: blockKeys.list,
				refetchType: "none",
			});
			// Their posts and threads leave your lists (or come back) the next
			// time each one loads; a list being read does not reorder under you.
			for (const queryKey of [FEED, THREADS]) {
				queryClient.invalidateQueries({ queryKey, refetchType: "none" });
			}
			// Whether the two can write to each other changed (#249), and what
			// a group chat shows and counts of them (#1964).
			for (const queryKey of [
				MESSAGES_KEY,
				GROUP_CHATS_KEY,
				GROUP_CHAT_KEY,
				NEWS_KEY,
			]) {
				queryClient.invalidateQueries({ queryKey });
			}
			if (!next.blocked) {
				// Their profile starts over: its tabs were read as empty.
				for (const queryKey of profilePosts(steamId)) {
					queryClient.removeQueries({ queryKey, type: "inactive" });
				}
				return;
			}
			queryClient.setQueryData<FollowLink>(followKeys.status(steamId), {
				followedBy: false,
				following: false,
			});
			for (const id of [steamId, viewer]) {
				if (id) {
					queryClient.invalidateQueries({ queryKey: followKeys.counts(id) });
				}
			}
			// It also ended a friendship and any open friend request (#149).
			for (const queryKey of [
				followKeys.friend(steamId),
				followKeys.requests,
			]) {
				queryClient.invalidateQueries({ queryKey });
			}
			queryClient.invalidateQueries({
				queryKey: followKeys.lists,
				refetchType: "none",
			});
		},
	});
}
