"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import type { ReactNode } from "react";
import { ChannelRow } from "@/components/chat/channel-row";
import {
	SAMPLE_CHANNELS,
	SAMPLE_CHANNELS_COMPACT,
} from "@/components/chat/chat-samples";
import { QueryView } from "@/components/site/query-state";
import type { ChatChannelsQuery } from "./use-chat-channels";

const NO_EMOTES: Record<string, string> = {};

/**
 * The channels of a loaded list with loading, error (retry) and empty
 * states: the chat page's list pane and, `compact`, the mini chat dropdown.
 */
export function ChannelList({
	query,
	shown,
	activeId,
	onSelect,
	empty,
	emotes = NO_EMOTES,
	compact = false,
}: {
	query: ChatChannelsQuery;
	/** The channels to show (filtered or ordered by the caller). */
	shown: ChatChannel[];
	activeId: string | null;
	onSelect: (channel: ChatChannel) => void;
	/** Why the list is empty and what to do. */
	empty: ReactNode;
	/** The emotes of the message lines (`compact` rows have none). */
	emotes?: Record<string, string>;
	compact?: boolean;
}) {
	return (
		<QueryView
			data={query.data ? shown : undefined}
			empty={empty}
			error={query.data ? null : query.error}
			errorTitle="Couldn't load channels"
			isEmpty={(channels) => channels.length === 0}
			label="Loading channels"
			loading={query.isPending}
			onRetry={() => query.refetch()}
			sample={compact ? SAMPLE_CHANNELS_COMPACT : SAMPLE_CHANNELS}
		>
			{(channels) => (
				<ul aria-label="Channels" className="space-y-0.5">
					{channels.map((channel) => (
						<ChannelRow
							active={channel.id === activeId}
							channel={channel}
							compact={compact}
							emotes={emotes}
							key={channel.id}
							onSelect={onSelect}
						/>
					))}
				</ul>
			)}
		</QueryView>
	);
}
