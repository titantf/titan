"use client";

// The bell on a followed player's profile (#5094): be told about their new
// posts. It is part of the follow, so it is saved with the follow's own PUT.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import { type FollowLink, followKeys, followTurn } from "./follow-queries";

/**
 * Turn the bell on or off. The button changes at once and goes back if the
 * server says no. Not `useInstantSave`: a follow button beside it changes the
 * same data, and an unfollow in the meantime must stay.
 */
export function useSetPostBell(steamId: string, name: string) {
	const queryClient = useQueryClient();
	// The friend state is the follow state with more on it.
	const keys = [followKeys.status(steamId), followKeys.friend(steamId)];
	const show = (notifyPosts: boolean) => {
		for (const queryKey of keys) {
			queryClient.setQueryData<FollowLink>(queryKey, (link) =>
				link?.following ? { ...link, notifyPosts } : link
			);
		}
	};
	return useMutation<FollowLink, Error, boolean>({
		mutationFn: (notifyPosts) =>
			api.put<FollowLink>(`/api/social/follows/${steamId}`, {
				following: true,
				notifyPosts,
			}),
		// Lists read meanwhile leave this player's follow state alone.
		mutationKey: followKeys.set(steamId),
		onError: (error, notifyPosts) => {
			show(!notifyPosts);
			errorToast(error, "Could not change the bell. Try again.");
		},
		onMutate: async (notifyPosts) => {
			await Promise.all(
				keys.map((queryKey) => queryClient.cancelQueries({ queryKey }))
			);
			show(notifyPosts);
		},
		onSuccess: (next, notifyPosts) => {
			const on = next.notifyPosts ?? notifyPosts;
			show(on);
			toast.success(
				on
					? `You hear about new posts by ${name}`
					: `You no longer hear about new posts by ${name}`
			);
		},
		scope: followTurn(steamId),
	});
}
