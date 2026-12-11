"use client";

import type { ChannelList, ChatChannel } from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

/** Player counts move: the list refreshes this often while it is shown. */
const CHANNELS_REFRESH_MS = 30_000;

/**
 * The channel list (Global, then the servers), the one query behind the chat
 * page's list pane and the mini chat's dropdown. `q` is the server-side
 * search; an empty `q` is the shared, cached full list. Chat reads need an
 * account, so pass `enabled: false` for signed-out visitors.
 */
export function useChatChannels(q = "", { enabled = true } = {}) {
	return useQuery({
		enabled,
		placeholderData: (previous) => previous,
		queryFn: () => api.get<ChannelList>("/api/chat/channels", { q }),
		queryKey: ["chat", "channels", q],
		refetchInterval: CHANNELS_REFRESH_MS,
	});
}

export type ChatChannelsQuery = ReturnType<typeof useChatChannels>;

/** A channel by id from a loaded list (the open conversation's details). */
export const findChannel = (
	list: ChannelList | undefined,
	id: string | null
): ChatChannel | null =>
	(id && list?.channels.find((c) => c.id === id)) || null;
