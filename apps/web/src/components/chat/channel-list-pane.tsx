"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { useDeferredValue, useState } from "react";

import { ChannelFilterMenu } from "./channel-filter-menu";
import type { ChannelFilter } from "./channel-filters";
import { filterChannels, filterCounts } from "./channel-filters";
import { ChannelList } from "./channel-list";
import { SearchPill } from "./search-pill";
import { useChatChannels } from "./use-chat-channels";

const EMPTY_TEXT: Record<ChannelFilter, string> = {
	all: "No channels right now. Try again in a minute.",
	empty: "Every open server has players right now.",
	players: "Nobody is on a server right now.",
};

/** Why the list is empty, and what to do about it. */
function EmptyList({
	searching,
	filter,
	onShowAll,
}: {
	searching: boolean;
	filter: ChannelFilter;
	onShowAll: () => void;
}) {
	const text = searching
		? "No server matches that search. Try a map, a country or part of a name."
		: EMPTY_TEXT[filter];
	return (
		<div className="space-y-3 px-3 py-6 text-center">
			<p className="text-muted-foreground text-sm">{text}</p>
			{filter === "all" ? null : (
				<Button onClick={onShowAll} size="sm" variant="outline">
					Show all channels
				</Button>
			)}
		</div>
	);
}

/**
 * The left pane of the chat page, like X's: a big "Chat" title with the
 * filter pill, the round search under it, then the conversations (Global
 * and the servers). Search is the server query; the filter runs on the
 * loaded list.
 */
export function ChannelListPane({
	activeId,
	onSelect,
}: {
	activeId: string | null;
	onSelect: (channel: ChatChannel) => void;
}) {
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<ChannelFilter>("all");
	const q = useDeferredValue(search.trim());
	const channels = useChatChannels(q);
	const all = channels.data?.channels ?? [];
	const shown = filterChannels(all, filter);

	return (
		<div className="flex h-full flex-col">
			<div className="space-y-3 px-4 pb-3 md:pt-5">
				<div className="flex items-center justify-between gap-3">
					{/* The page's h1 is chat-app.tsx's (this pane is hidden on a phone in a channel). */}
					<h2 className="font-display text-[28px] leading-none font-extrabold uppercase">
						Chat
					</h2>
					<ChannelFilterMenu
						counts={filterCounts(all)}
						onChange={setFilter}
						value={filter}
					/>
				</div>
				<SearchPill
					label="Search servers"
					onChange={setSearch}
					value={search}
				/>
			</div>
			<div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
				<ChannelList
					activeId={activeId}
					empty={
						<EmptyList
							filter={filter}
							onShowAll={() => setFilter("all")}
							searching={q !== ""}
						/>
					}
					onSelect={onSelect}
					query={channels}
					shown={shown}
				/>
			</div>
		</div>
	);
}
