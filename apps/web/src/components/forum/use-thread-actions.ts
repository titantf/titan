"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import type { ThreadDetail, ToggleReactionResponse } from "./types";
import { rewardMessage } from "./types";

export const threadKey = (id: string) => ["forum", "thread", id] as const;

export function useThreadActions(detail: ThreadDetail) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const invalidateMe = useInvalidateMe();
	const { id } = detail.thread;
	const setDetail = (patch: (d: ThreadDetail) => ThreadDetail) =>
		queryClient.setQueryData<ThreadDetail>(threadKey(id), (d) =>
			d ? patch(d) : d
		);
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: threadKey(id) });

	const subscribe = useMutation({
		mutationFn: () =>
			api.put<{ subscribed: boolean }>(
				`/api/forum/threads/${id}/subscription`,
				{ subscribed: !detail.viewer.subscribed }
			),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: ({ subscribed }) => {
			setDetail((d) => ({ ...d, viewer: { ...d.viewer, subscribed } }));
			toast.success(
				subscribed
					? "Subscribed. You will be notified about new activity."
					: "Unsubscribed from this thread."
			);
		},
	});
	const react = useMutation({
		mutationFn: (emoteId: string) =>
			api.put<ToggleReactionResponse>(`/api/forum/threads/${id}/reactions`, {
				emoteId,
				reacted: !detail.reactions.some(
					(g) => g.emote.id === emoteId && g.mine
				),
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (r) => {
			setDetail((d) => ({
				...d,
				reactions: r.reactions,
				stats: {
					...d.stats,
					reactions: r.reactions.reduce((n, g) => n + g.count, 0),
				},
			}));
			const reward = rewardMessage(r.reward);
			if (reward) {
				toast.success(reward);
				invalidateMe();
			}
		},
	});
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/forum/threads/${id}`),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Thread deleted.");
			queryClient.invalidateQueries({ queryKey: ["forum"] });
			router.push("/forum");
		},
	});
	const moderate = useMutation({
		mutationFn: (body: { locked?: boolean; pinned?: boolean }) =>
			api.patch<{ locked: boolean; pinned: boolean }>(
				`/api/forum/threads/${id}/moderation`,
				body
			),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (r) => {
			setDetail((d) => ({ ...d, thread: { ...d.thread, ...r } }));
			refresh();
		},
	});
	return { moderate, react, refresh, remove, setDetail, subscribe };
}

export type ThreadActions = ReturnType<typeof useThreadActions>;
