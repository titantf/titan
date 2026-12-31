"use client";

// Queries and the mutation behind the friends list and friend requests (#149).
// The keys live with the follow ones (`followKeys`): a friendship is two
// follows, so a follow, an unfollow and a block refresh these too.
import type {
	FriendListPage,
	FriendRequestKind,
	FriendStatus,
} from "@hype/contracts/friend-requests";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { errorToast } from "@/components/social/feedback";
import {
	type FollowLink,
	followKeys,
	followTurn,
	refreshAfterFollow,
	STATUS_FRESH_MS,
	seedFollowLinks,
	useViewerSteamId,
} from "@/components/social/follow-queries";
import type { AuthorSummary } from "@/components/social/types";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

type Page = FriendListPage<AuthorSummary>;

/** Friends, or which request is open. Off when signed out and on yourself. */
export function useFriendStatus(steamId: string) {
	const viewer = useViewerSteamId();
	return useQuery({
		enabled: Boolean(viewer) && viewer !== steamId,
		queryFn: () =>
			api.get<FriendStatus>(`/api/social/friends/${steamId}/status`),
		queryKey: followKeys.friend(steamId),
		staleTime: STATUS_FRESH_MS,
	});
}

/** A player's friends, newest friendship first, a page at a time. */
export function useFriendList(steamId: string) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	return useInfiniteQuery({
		getNextPageParam: (last: Page) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: async ({ pageParam }) => {
			const page = await api.get<Page>(`/api/social/friends/${steamId}`, {
				cursor: pageParam,
			});
			seedFollowLinks(queryClient, viewer ? page.items : []);
			return page;
		},
		queryKey: followKeys.friends(steamId),
	});
}

/** The viewer's own open requests, newest first, a page at a time. */
export function useFriendRequests(kind: FriendRequestKind, enabled = true) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: (last: Page) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<Page>("/api/social/friends/requests", {
				cursor: pageParam,
				kind,
			}),
		queryKey: [...followKeys.requests, kind],
		staleTime: STATUS_FRESH_MS,
	});
}

export type FriendAction =
	| "accept"
	| "cancel"
	| "decline"
	| "remove"
	| "request";

const SEND: Record<FriendAction, (path: string) => Promise<FriendStatus>> = {
	accept: (path) => api.post<FriendStatus>(`${path}/accept`),
	cancel: (path) => api.delete<FriendStatus>(`${path}/request`),
	decline: (path) => api.post<FriendStatus>(`${path}/decline`),
	remove: (path) => api.delete<FriendStatus>(path),
	request: (path) => api.put<FriendStatus>(`${path}/request`),
};

const FAILED: Record<FriendAction, string> = {
	accept: "Could not accept the request. Try again.",
	cancel: "Could not take the request back. Try again.",
	decline: "Could not decline the request. Try again.",
	remove: "Could not remove this friend. Try again.",
	request: "Could not send the request. Try again.",
};

function doneText(action: FriendAction, name: string, next: FriendStatus) {
	if (next.state === "friends") {
		return `You and ${name} are now friends`;
	}
	return {
		accept: "Request accepted",
		cancel: `Request taken back. You still follow ${name}.`,
		decline: `Request declined. ${name} is not told.`,
		remove: `${name} is no longer your friend`,
		request: `Friend request sent to ${name}`,
	}[action];
}

/** Request, take back, accept, decline or remove, for one player. */
export function useFriendAction(steamId: string, name: string) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	return useMutation<FriendStatus, Error, FriendAction>({
		mutationFn: (action) => SEND[action](`/api/social/friends/${steamId}`),
		// Lists read meanwhile leave this player's follow state alone.
		mutationKey: followKeys.set(steamId),
		onError: (error, action) => {
			errorToast(error, FAILED[action]);
			// It may have been answered or taken back in the meantime.
			queryClient.invalidateQueries({ queryKey: followKeys.friend(steamId) });
			queryClient.invalidateQueries({ queryKey: followKeys.requests });
		},
		onSuccess: (next, action) => {
			queryClient.setQueryData<FriendStatus>(followKeys.friend(steamId), next);
			queryClient.setQueryData<FollowLink>(followKeys.status(steamId), {
				followedBy: next.followedBy,
				following: next.following,
				notifyPosts: next.notifyPosts,
			});
			refreshAfterFollow(queryClient, steamId, viewer);
			toast.success(doneText(action, name, next));
		},
		scope: followTurn(steamId),
	});
}
