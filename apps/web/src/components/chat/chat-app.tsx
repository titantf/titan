"use client";

import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import type { SponsorLine } from "@hype/contracts/sponsor-lines";
import { Button } from "@hype/ui/components/button";
import { ResizeHandle } from "@hype/ui/components/resize-handle";
import { useResizablePane } from "@hype/ui/hooks/use-resizable-pane";
import { CHAT_LIST_LIMITS, paneWidthCss } from "@hype/ui/lib/resize";
import { cn } from "@hype/ui/lib/utils";
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";

import {
	setChatListWidth,
	useChatListWidth,
} from "@/hooks/use-chat-list-width";
import { useRefocusOnChange } from "@/hooks/use-refocus";

import { chatHref } from "./channel-identity";
import { ChannelListPane } from "./channel-list-pane";
import { ChannelView } from "./channel-view";
import { CHAT_VIEW, CHAT_VIEW_OPEN } from "./page-skeletons";
import { SponsorSlot } from "./sponsor-line";
import { findChannel, useChatChannels } from "./use-chat-channels";
import { useSponsorLine } from "./use-sponsor-line";

const LIST_PANE_ID = "chat-list";
/** From `md`, where both panes show; a phone's list is the whole page. */
const LIST_PANE =
	"relative min-h-0 w-full shrink-0 md:block md:rounded-3xl md:bg-card";
/** Until the player drags the edge (the skeleton's width, ChatSkeleton). */
const LIST_PANE_DEFAULT = "md:w-[340px] lg:w-[372px]";
const LIST_PANE_CHOSEN = "md:w-(--chat-list-width)";

/** The channel list's card, as wide as the player dragged it (#1455). */
function ListPane({
	children,
	className,
	initialWidth,
}: {
	children: ReactNode;
	className: string;
	initialWidth: number | null;
}) {
	const { handle, paneRef, width } = useResizablePane({
		limits: CHAT_LIST_LIMITS,
		onSave: setChatListWidth,
		width: useChatListWidth(initialWidth),
	});
	return (
		<aside
			className={cn(
				LIST_PANE,
				width === null ? LIST_PANE_DEFAULT : LIST_PANE_CHOSEN,
				className
			)}
			id={LIST_PANE_ID}
			ref={paneRef}
			style={
				width === null
					? undefined
					: ({
							"--chat-list-width": paneWidthCss(width, CHAT_LIST_LIMITS),
						} as CSSProperties)
			}
		>
			{children}
			<ResizeHandle
				className="hidden md:block"
				controls={LIST_PANE_ID}
				label="Resize channel list"
				placement="gap"
				{...handle}
			/>
		</aside>
	);
}

/** Nothing picked yet (desktop): one title, one line, one button. */
function Welcome({ onStart }: { onStart: () => void }) {
	return (
		<div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
			<h2 className="max-w-md font-display font-extrabold text-[clamp(2rem,4vw,3rem)] uppercase leading-[0.95]">
				Chat with every server
			</h2>
			<p className="max-w-sm text-muted-foreground">
				Global reaches players on all servers. Pick a server on the left to talk
				to just its players.
			</p>
			<Button
				className="mt-2 h-11 rounded-full bg-brand px-6 font-bold text-[15px] text-brand-foreground hover:bg-brand/85"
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
	initialListWidth = null,
	initialSponsor = null,
}: {
	initialChannel?: string | null;
	/** The channel list's saved width, from its cookie. */
	initialListWidth?: number | null;
	/** The sponsor line running when the page loaded (#99). */
	initialSponsor?: SponsorLine | null;
}) {
	const [activeId, setActiveId] = useState<string | null>(initialChannel);
	const channels = useChatChannels();
	const active = findChannel(channels.data, activeId);
	const sponsor = useSponsorLine(initialSponsor);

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
			<ListPane
				className={activeId ? "hidden" : "block"}
				initialWidth={initialListWidth}
			>
				<ChannelListPane
					activeId={activeId}
					onSelect={(channel) => setActiveId(channel.id)}
				/>
			</ListPane>
			<section
				aria-label="Conversation"
				className={cn(
					"min-h-0 min-w-0 flex-1 flex-col md:flex",
					activeId ? "flex" : "hidden"
				)}
			>
				{activeId ? (
					<ChannelView
						aboveComposer={
							<SponsorSlot line={sponsor.line} onClose={sponsor.close} />
						}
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
