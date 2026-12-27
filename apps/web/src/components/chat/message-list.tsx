"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ComponentProps, memo } from "react";
import {
	type BubbleSize,
	MessageGroup,
	NewMessagesMarker,
	PresenceLine,
} from "@/components/chat/message-bubbles";
import { type Entry, groupEntries } from "@/components/chat/message-groups";
import { MapChangeLine, MapChangeMarker } from "./map-change-marker";

// The feed (use-channel-feed.ts) reads these from here.
export {
	byTime,
	type Entry,
	freshEntries,
	messageEntry,
	unseenEvents,
	unseenMaps,
	unseenMessages,
} from "@/components/chat/message-groups";

type GroupProps = ComponentProps<typeof MessageGroup>;

/** The same lines drawn the same way: `groupEntries` makes new lists. */
function sameGroup(
	{ msgs: before, ...prev }: GroupProps,
	{ msgs: after, ...next }: GroupProps
): boolean {
	const keys = Object.keys(next) as (keyof typeof next)[];
	return (
		before.length === after.length &&
		before.every((msg, i) => msg === after[i]) &&
		keys.every((key) => prev[key] === next[key])
	);
}

// The list grows in steps while a channel opens (use-drawn-lines.ts): lines
// that are on the page already are not drawn again.
const Bubbles = memo(MessageGroup, sameGroup);
const Presence = memo(PresenceLine);

/**
 * The channel timeline: bubble groups, join/leave/hop lines, map change markers
 * (lines in Global) and the unread marker. The same list renders the chat
 * page (`size="default"`) and the mini chat (`size="compact"`). Memoized: the
 * view re-renders on every scroll and live count, the list only when its
 * lines change.
 */
export const MessageList = memo(function MessageListLines({
	entries,
	emotes,
	showServer,
	canModerate,
	onDelete,
	size = "default",
	filling = false,
}: {
	entries: Entry[];
	emotes: Record<string, string>;
	showServer: boolean;
	canModerate: boolean;
	onDelete: (id: string) => void;
	size?: BubbleSize;
	/** Older lines are still being added: they are not news to read out. */
	filling?: boolean;
}) {
	// The only live region of the channel: new messages are read as
	// "<author>: <text>"; loading, errors and the player list stay outside.
	return (
		<div
			aria-label="Messages"
			aria-live={filling ? "off" : "polite"}
			aria-relevant="additions"
			className={cn("flex flex-col", size === "compact" ? "gap-3" : "gap-4")}
			role="log"
		>
			{groupEntries(entries).map((group) => {
				if (group.kind === "marker") {
					return <NewMessagesMarker key={group.id} />;
				}
				if (group.kind === "event") {
					return <Presence ev={group.ev} key={group.id} />;
				}
				if (group.kind === "map") {
					// Global names the server (a line); a server channel a marker.
					return group.change.server ? (
						<MapChangeLine
							change={group.change}
							key={group.id}
							server={group.change.server}
						/>
					) : (
						<MapChangeMarker change={group.change} key={group.id} size={size} />
					);
				}
				return (
					<Bubbles
						author={group.author}
						canModerate={canModerate}
						emotes={emotes}
						key={group.id}
						msgs={group.msgs}
						onDelete={onDelete}
						showServer={showServer}
						side={group.side}
						size={size}
					/>
				);
			})}
		</div>
	);
});
