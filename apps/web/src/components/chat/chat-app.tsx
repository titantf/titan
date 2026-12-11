"use client";

import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";

import { useRefocusOnChange } from "@/hooks/use-refocus";

import { chatHref } from "./channel-identity";
import { ChannelListPane } from "./channel-list-pane";
import { ChannelView } from "./channel-view";
import { CHAT_VIEW, CHAT_VIEW_OPEN } from "./page-skeletons";
import { findChannel, useChatChannels } from "./use-chat-channels";

/** Nothing picked yet (desktop): one title, one line, one button. */
function Welcome({ onStart }: { onStart: () => void }) {
	return (
		<div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
			<h2 className="font-display max-w-md text-[clamp(2rem,4vw,3rem)] leading-[0.95] font-extrabold uppercase">
				Chat with every server
			</h2>
			<p className="text-muted-foreground max-w-sm">
				Global reaches players on all servers. Pick a server on the left to talk
				to just its players.
			</p>
			<Button
				className="bg-brand text-brand-foreground hover:bg-brand/85 mt-2 h-11 rounded-full px-6 text-[15px] font-bold"
				onClick={onStart}
			>
				Start chatting
			</Button>
		</div>
	);
}

/**
 * Cross-server chat client (legacy chat.php), laid out like X's chat: the
 * channel list on a card on the left, the conversation on the page. On a
 * phone the list comes first and a channel opens full screen. The page is
 * an app view: one window tall, only its panes scroll (CHAT_VIEW).
 */
export function ChatApp({
	initialChannel = null,
}: {
	initialChannel?: string | null;
}) {
	const [activeId, setActiveId] = useState<string | null>(initialChannel);
	const channels = useChatChannels();
	const active = findChannel(channels.data, activeId);

	// Keep the address in step, so a reload or a shared link opens the same channel.
	useEffect(() => {
		const url = chatHref(activeId);
		if (`${window.location.pathname}${window.location.search}` !== url) {
			window.history.replaceState(null, "", url);
		}
	}, [activeId]);

	// "Start chatting" / "Back to channels" unmount themselves: land on the
	// message box (or the channel list) instead of <body>.
	const rootRef = useRef<HTMLDivElement>(null);
	useRefocusOnChange(activeId, () =>
		rootRef.current?.querySelector<HTMLElement>(
			activeId ? "[data-chat-input]:not(:disabled)" : "[data-chat-channel]"
		)
	);

	return (
		<div
			className={cn(CHAT_VIEW, activeId ? CHAT_VIEW_OPEN : null)}
			ref={rootRef}
		>
			{/* Outside the list pane: a phone hides the pane while a channel is open. */}
			<h1 className="sr-only">Chat</h1>
			<aside
				className={cn(
					"md:bg-card min-h-0 w-full shrink-0 md:block md:w-[340px] md:rounded-3xl lg:w-[372px]",
					activeId ? "hidden" : "block"
				)}
			>
				<ChannelListPane
					activeId={activeId}
					onSelect={(channel) => setActiveId(channel.id)}
				/>
			</aside>
			<section
				aria-label="Conversation"
				className={cn(
					"min-h-0 min-w-0 flex-1 flex-col md:flex",
					activeId ? "flex" : "hidden"
				)}
			>
				{activeId ? (
					<ChannelView
						channel={active}
						channelId={activeId}
						key={activeId}
						onBack={() => setActiveId(null)}
					/>
				) : (
					<Welcome onStart={() => setActiveId(GLOBAL_CHANNEL)} />
				)}
			</section>
		</div>
	);
}
