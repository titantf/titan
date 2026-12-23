"use client";

// The thin data layer of the news parts: the proposed endpoints, their query
// keys and the two changes a player can make. Engineering builds the server
// side; the preview page answers these addresses from sample data.
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef } from "react";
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

/** The lists a news choice changes: the feed and the bot pages. */
const refreshLists = (queryClient: QueryClient) =>
	Promise.all([
		queryClient.invalidateQueries({ queryKey: ["social", "feed"] }),
		queryClient.invalidateQueries({ queryKey: ["social", "bots"] }),
	]);

/**
 * Everything a news choice changes: the lists and the settings. `onLists`
 * takes over the lists: see `useListsAfterClose`.
 */
function useRefreshNews(onLists?: () => void) {
	const queryClient = useQueryClient();
	return () =>
		Promise.all([
			onLists ? onLists() : refreshLists(queryClient),
			queryClient.invalidateQueries({ queryKey: NEWS_PREFS_KEY }),
		]);
}

/**
 * For the news settings opened from a post: the lists reload once they have
 * closed. Sooner, and a post that is hidden now would take its open settings
 * away with it. Use it in the part of the dialog that goes when it closes.
 */
export function useListsAfterClose() {
	const queryClient = useQueryClient();
	const state = useRef({ changed: false, closed: false });
	useEffect(() => {
		const now = state.current;
		now.closed = false;
		return () => {
			now.closed = true;
			// biome-ignore lint/suspicious/noUnnecessaryConditions: a save below sets it while the dialog is open
			if (now.changed) {
				now.changed = false;
				refreshLists(queryClient).catch(() => undefined);
			}
		};
	}, [queryClient]);
	return () => {
		// A save, or the Undo in its toast, may land after the close.
		// biome-ignore lint/suspicious/noUnnecessaryConditions: the cleanup above sets it when the dialog closes
		if (state.current.closed) {
			refreshLists(queryClient).catch(() => undefined);
		} else {
			state.current.changed = true;
		}
	};
}

/**
 * PUT /api/social/bots/<id>/mute { muted }. Muting says what happens and
 * offers Undo in the same toast; the feed reloads without the bot's posts.
 */
export function useMuteBot(onLists?: () => void) {
	const refresh = useRefreshNews(onLists);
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
export function useHideAllNews(onLists?: () => void) {
	const refresh = useRefreshNews(onLists);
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
