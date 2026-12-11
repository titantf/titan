"use client";

// The thin data layer of the news parts: the proposed endpoints, their query
// keys and the two changes a player can make. Engineering builds the server
// side; the preview page answers these addresses from sample data.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { errorToast } from "../feedback";
import type { BotProfile, NewsBotSummary, NewsPrefs } from "./types";

export const NEWS_PREFS_KEY = ["social", "news-prefs"] as const;
export const botKey = (slug: string) => ["social", "bots", slug] as const;

/** GET /api/social/news/prefs: the player's news choices. */
export function useNewsPrefs() {
	return useQuery({
		queryFn: () => api.get<NewsPrefs>("/api/social/news/prefs"),
		queryKey: NEWS_PREFS_KEY,
	});
}

/** GET /api/social/bots/<slug>: a bot's profile. */
export function useBotProfile(slug: string, initial?: BotProfile) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<BotProfile>(`/api/social/bots/${slug}`),
		queryKey: botKey(slug),
	});
}

/** Everything a news choice changes: the feed, the bot pages, the settings. */
function useRefreshNews() {
	const queryClient = useQueryClient();
	return () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: ["social", "feed"] }),
			queryClient.invalidateQueries({ queryKey: ["social", "bots"] }),
			queryClient.invalidateQueries({ queryKey: NEWS_PREFS_KEY }),
		]);
}

/**
 * PUT /api/social/bots/<id>/mute { muted }. Muting says what happens and
 * offers Undo in the same toast; the feed reloads without the bot's posts.
 */
export function useMuteBot() {
	const refresh = useRefreshNews();
	const mutation = useMutation({
		mutationFn: ({ bot, muted }: { bot: NewsBotSummary; muted: boolean }) =>
			api.put<{ muted: boolean }>(`/api/social/bots/${bot.id}/mute`, {
				muted,
			}),
		onError: (error) => errorToast(error),
		onSuccess: async (data, { bot }) => {
			await refresh();
			if (data.muted) {
				toast.success(`Muted ${bot.name}`, {
					action: {
						label: "Undo",
						onClick: () => mutation.mutate({ bot, muted: false }),
					},
					description: "Its posts are hidden from your feed.",
				});
			} else {
				toast.success(`${bot.name} is back in your feed`);
			}
		},
	});
	return mutation;
}

/** PATCH /api/social/news/prefs { hideAll }. */
export function useHideAllNews() {
	const refresh = useRefreshNews();
	return useMutation({
		mutationFn: (hideAll: boolean) =>
			api.patch<NewsPrefs>("/api/social/news/prefs", { hideAll }),
		onError: (error) => errorToast(error),
		onSuccess: async (data) => {
			await refresh();
			toast.success(
				data.hideAll
					? "News is hidden from your feed"
					: "News is back in your feed"
			);
		},
	});
}
