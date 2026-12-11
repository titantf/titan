"use client";

import { cn } from "@hype/ui/lib/utils";
import type { BubbleSize } from "./message-bubbles";
import {
	MessageGroup,
	NewMessagesMarker,
	PresenceLine,
} from "./message-bubbles";
import type { Entry } from "./message-groups";
import { groupEntries } from "./message-groups";

// The feed (use-channel-feed.ts) reads these from here.
export {
	type Entry,
	freshEntries,
	messageEntry,
	unseenMessages,
} from "./message-groups";

/**
 * The channel timeline: bubble groups, join/leave lines and the unread
 * marker. The same list renders the chat page (`size="default"`) and the
 * mini chat (`size="compact"`).
 */
export function MessageList({
	entries,
	emotes,
	showServer,
	canModerate,
	onDelete,
	size = "default",
}: {
	entries: Entry[];
	emotes: Record<string, string>;
	showServer: boolean;
	canModerate: boolean;
	onDelete: (id: string) => void;
	size?: BubbleSize;
}) {
	// The only live region of the channel: new messages are read as
	// "<author>: <text>"; loading, errors and the player list stay outside.
	return (
		<div
			aria-label="Messages"
			aria-live="polite"
			aria-relevant="additions"
			className={cn("flex flex-col", size === "compact" ? "gap-3" : "gap-4")}
			role="log"
		>
			{groupEntries(entries).map((group) => {
				if (group.kind === "marker") {
					return <NewMessagesMarker key={group.id} />;
				}
				if (group.kind === "event") {
					return <PresenceLine ev={group.ev} key={group.id} />;
				}
				return (
					<MessageGroup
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
}
