"use client";

import type { ChannelList, ChatChannel } from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";

import { useAccountKey } from "@/hooks/use-account-value";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { CHAT_READS, takeAccountReads } from "./chat-reads";

/** Player counts move: the list refreshes this often while it is shown. */
const CHANNELS_REFRESH_MS = 30_000;

/**
 * The channel list (Global, then the servers), the one query behind the chat
 * page's list pane and the mini chat's dropdown. `q` is the server-side
 * search; an empty `q` is the shared, cached full list. Chat reads need an
 * account, so pass `enabled: false` for signed-out visitors. `initial` is the
 * full list as the server read it.
 */
export function useChatChannels(
	q = "",
	{ enabled = true, initial }: { enabled?: boolean; initial?: ChannelList } = {}
) {
	const marksKey = useAccountKey(CHAT_READS);
	return useQuery({
		enabled,
		initialData: q === "" ? initial : undefined,
		// Shown at once, asked again at once: only the browser can take the
		// account's read marks from the answer.
		initialDataUpdatedAt: 0,
		placeholderData: (previous) => previous,
		queryFn: async () => {
			const list = await api.get<ChannelList>("/api/chat/channels", { q });
			takeAccountReads(marksKey, list.reads);
			return list;
		},
		queryKey: ["chat", "channels", q],
		refetchInterval: livePoll(CHANNELS_REFRESH_MS),
	});
}

export type ChatChannelsQuery = ReturnType<typeof useChatChannels>;

/** A channel by id from a loaded list (the open conversation's details). */
export const findChannel = (
	list: ChannelList | undefined,
	id: string | null
): ChatChannel | null =>
	(id && list?.channels.find((c) => c.id === id)) || null;
