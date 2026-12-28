"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { ResizeHandle } from "@hype/ui/components/resize-handle";
import { useResizablePane } from "@hype/ui/hooks/use-resizable-pane";
import { CHAT_LIST_LIMITS, paneWidthCss } from "@hype/ui/lib/resize";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import { useRouter, useSelectedLayoutSegments } from "next/navigation";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { chatHref } from "@/components/chat/channel-identity";
import {
	setChatListWidth,
	useChatListWidth,
} from "@/hooks/use-chat-list-width";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import type { ChatLists } from "@/lib/chat-lists";
import { ChannelListPane } from "./channel-list-pane";
import { openChannel, useOpenChannel } from "./open-channel";
import { CHAT_VIEW, CHAT_VIEW_OPEN } from "./page-skeletons";

const LIST_PANE_ID = "chat-list";
/**
 * Beside the conversation where the page has room for both (CHAT_VIEW); else,
 * as on a phone, the list is the whole page.
 */
const LIST_PANE =
	"relative min-h-0 w-full shrink-0 md:rounded-3xl md:bg-card md:@min-[40rem]/chat:block";
/** Until the player drags the edge (the skeleton's width, ChatSkeleton). */
const LIST_PANE_DEFAULT =
	"md:@min-[40rem]/chat:w-[340px] lg:@min-[40rem]/chat:w-[372px]";
const LIST_PANE_CHOSEN = "md:@min-[40rem]/chat:w-(--chat-list-width)";

/** The list's card, as wide as the player dragged it (#1455). */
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
				className="hidden md:@min-[40rem]/chat:block"
				controls={LIST_PANE_ID}
				label="Resize channel list"
				placement="gap"
				{...handle}
			/>
		</aside>
	);
}

/**
 * The group chat at an address under /messages (#1964): `guild`, or the id of
 * a group.
 */
function groupAt(first?: string, second?: string): string | null {
	if (first === "group") {
		return second ?? null;
	}
	return first === "guild" ? first : null;
}

/** What the refocus lands on: the message box, or the first row of the list. */
function refocusTarget(open: boolean, messages: boolean): string {
	if (open) {
		return "[data-chat-input]:not(:disabled)";
	}
	return messages ? "[data-chat-player]" : "[data-chat-channel]";
}

/**
 * Chat and Messages (#249), laid out like X's chat: the channels and the
 * players on a card on the left, the open conversation (the page) beside it.
 * On a phone, or beside an open side menu that leaves no room for both, the
 * list comes first and a conversation takes its place. It
 * is an app view: one window tall, only its panes scroll (CHAT_VIEW).
 */
export function ChatShell({
	children,
	initialListWidth,
	lists,
}: {
	children: ReactNode;
	/** The list's saved width, from its cookie. */
	initialListWidth: number | null;
	/** What the server read of the lists, for the first paint. */
	lists?: ChatLists;
}) {
	const router = useRouter();
	const [section, first, second] = useSelectedLayoutSegments();
	const messages = section === "messages";
	const picked = useOpenChannel();
	const channelId = messages ? null : picked;
	const group = messages ? groupAt(first, second) : null;
	const player = messages && !group ? (first ?? null) : null;
	const openId = channelId ?? group ?? player;
	const open = openId !== null;

	const onSelect = ({ id }: ChatChannel) => {
		if (messages) {
			router.push(chatHref(id) as Route);
		} else {
			openChannel(id);
		}
	};

	// "Start chatting" and the back buttons unmount themselves: land on the
	// message box (or the list) instead of <body>.
	const rootRef = useRef<HTMLDivElement>(null);
	useRefocusOnChange(openId, () =>
		rootRef.current?.querySelector<HTMLElement>(refocusTarget(open, messages))
	);

	return (
		<div className={cn(CHAT_VIEW, open ? CHAT_VIEW_OPEN : null)} ref={rootRef}>
			{/* Outside the panes: a narrow page shows one at a time. A conversation
			    in Messages brings its own. */}
			{player || group ? null : (
				<h1 className="sr-only">{messages ? "Messages" : "Chat"}</h1>
			)}
			<ListPane
				className={open ? "hidden" : "block"}
				initialWidth={initialListWidth}
			>
				<ChannelListPane
					activeChat={group}
					activeId={channelId}
					activePlayer={player}
					initial={lists}
					onSelect={onSelect}
					playersFirst={messages}
				/>
			</ListPane>
			<section
				aria-label="Conversation"
				className={cn(
					"min-h-0 min-w-0 flex-1 flex-col md:@min-[40rem]/chat:flex",
					open ? "flex" : "hidden"
				)}
			>
				{children}
			</section>
		</div>
	);
}
