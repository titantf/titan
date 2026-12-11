"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import type { ReactNode } from "react";

import { QueryView } from "@/components/site/query-state";

import { ChannelRow } from "./channel-row";
import { SAMPLE_CHANNELS, SAMPLE_CHANNELS_COMPACT } from "./chat-samples";
import type { ChatChannelsQuery } from "./use-chat-channels";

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
	compact = false,
}: {
	query: ChatChannelsQuery;
	/** The channels to show (filtered or ordered by the caller). */
	shown: ChatChannel[];
	activeId: string | null;
	onSelect: (channel: ChatChannel) => void;
	/** Why the list is empty and what to do. */
	empty: ReactNode;
	compact?: boolean;
}) {
	return (
		<QueryView
			data={query.data ? shown : undefined}
			empty={empty}
			error={query.data ? null : query.error}
			errorTitle="Could not load channels"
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
							key={channel.id}
							onSelect={onSelect}
						/>
					))}
				</ul>
			)}
		</QueryView>
	);
}
