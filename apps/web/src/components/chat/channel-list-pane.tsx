"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import {
	useDeferredValue,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { withLasts } from "@/components/chat/channel-last";
import { SearchPill } from "@/components/chat/search-pill";
import { Inbox } from "@/components/social/messages/inbox";
import { useRendered } from "@/hooks/use-rendered";
import { ChannelFilterMenu } from "./channel-filter-menu";
import {
	CHANNEL_FILTERS,
	type ChannelFilter,
	filterChannels,
	filterCounts,
} from "./channel-filters";
import { ChannelList } from "./channel-list";
import { useChatChannels } from "./use-chat-channels";
import { useLiveLast } from "./use-live-last";

/** What the pane keeps for the next visit (#1623). */
const CHANNEL_LIST = defineList<{ show: ChannelFilter }>("chat-channels", {
	show: oneOf(
		CHANNEL_FILTERS.map(({ id }) => id),
		"all"
	),
});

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
 * The Messages page opens the list at its players: a phone would otherwise
 * show only servers. Once per visit, and never when the player has scrolled.
 */
function useStartAtPlayers(wanted: boolean, loaded: boolean, shown: boolean) {
	const scroller = useRef<HTMLDivElement>(null);
	const players = useRef<HTMLElement>(null);
	const done = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `shown` only runs it again
	useLayoutEffect(() => {
		const box = scroller.current;
		if (!wanted) {
			done.current = false;
			return;
		}
		// A phone hides the list while a conversation is open (`shown`): then it
		// has no height yet, and the jump waits for the way back.
		if (done.current || !loaded || !box?.clientHeight) {
			return;
		}
		done.current = true;
		if (box.scrollTop === 0 && players.current) {
			box.scrollTop = players.current.offsetTop;
		}
	}, [wanted, loaded, shown]);
	return { players, scroller };
}

/**
 * The left pane of Chat and Messages, like X's: a big "Chat" title with the
 * filter pill, the round search under it, then the channels (Global and the
 * servers) and the players you wrote with (#249), with your guild
 * and group chats above them (#1964). Search is the server query for channels
 * and a name match for the rest; the filter runs on the loaded channels.
 */
export function ChannelListPane({
	activeChat,
	activeId,
	activePlayer,
	onSelect,
	playersFirst,
}: {
	/** `guild` or the id of the open group chat. */
	activeChat: string | null;
	activeId: string | null;
	/** SteamID64 of the open private conversation. */
	activePlayer: string | null;
	onSelect: (channel: ChatChannel) => void;
	/** Scrolls to the players on arrival (the Messages page). */
	playersFirst: boolean;
}) {
	const [search, setSearch] = useState("");
	const { pending, reset, set, values } = useListMemory(CHANNEL_LIST);
	const filter = values.show;
	const q = useDeferredValue(search.trim());
	const channels = useChatChannels(q);
	// A phone hides the list behind an open conversation: no stream then.
	const root = useRef<HTMLDivElement>(null);
	// The stream goes on from where the list was read, so it waits for the first
	// list: opened before it, the stream would have it read again (#2535).
	const loaded = !channels.isPending;
	const live = useLiveLast(
		useRendered(root) && loaded,
		channels.data?.live ?? null
	);
	const all = useMemo(
		() => withLasts(channels.data?.channels ?? [], live.lasts),
		[channels.data, live.lasts]
	);
	const emotes = useMemo(
		() => ({ ...channels.data?.emotes, ...live.emotes }),
		[channels.data, live.emotes]
	);
	const shown = filterChannels(all, filter);
	const { players, scroller } = useStartAtPlayers(
		playersFirst,
		loaded,
		activePlayer === null && activeChat === null
	);

	return (
		<div className="flex h-full flex-col" ref={root} {...pending}>
			<div className="space-y-3 px-4 pb-3 md:pt-5">
				<div className="flex items-center justify-between gap-3">
					{/* The page's h1 is chat-shell.tsx's (this pane is hidden on a phone in a conversation). */}
					<h2 className="font-display font-extrabold text-[28px] uppercase leading-none">
						Chat
					</h2>
					<ChannelFilterMenu
						counts={filterCounts(all)}
						onChange={(show) => set({ show })}
						value={filter}
					/>
				</div>
				<SearchPill
					label="Search servers and players"
					onChange={setSearch}
					value={search}
				/>
			</div>
			<div
				className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3"
				ref={scroller}
			>
				<ChannelList
					activeId={activeId}
					emotes={emotes}
					empty={
						<EmptyList filter={filter} onShowAll={reset} searching={q !== ""} />
					}
					onSelect={onSelect}
					query={channels}
					shown={shown}
				/>
				<Inbox
					activeChat={activeChat}
					activePlayer={activePlayer}
					q={q}
					ref={players}
				/>
			</div>
		</div>
	);
}
