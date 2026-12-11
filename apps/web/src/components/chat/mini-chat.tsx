"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowUpRightIcon,
	ChevronDownIcon,
	PictureInPicture2Icon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRef } from "react";

import { useRefocusOnChange } from "@/hooks/use-refocus";
import { useRendered } from "@/hooks/use-rendered";

import { ChannelAvatar } from "./channel-avatar";
import { channelName, channelStub, chatHref } from "./channel-identity";
import { ChannelPicker } from "./channel-picker";
import { ChannelView } from "./channel-view";
import type { DockAction } from "./mini-chat-dock";
import { findChannel, useChatChannels } from "./use-chat-channels";
import { useMiniChatDock } from "./use-mini-chat-dock";

const ICON_BUTTON = "shrink-0 rounded-full";

/** Closes the panel or the pill back into the side panel. */
function PutBackButton({ act }: { act: (action: DockAction) => void }) {
	return (
		<Button
			aria-label="Put chat back in the side panel"
			className={ICON_BUTTON}
			onClick={() => act("close")}
			size="icon-sm"
			variant="ghost"
		>
			<XIcon />
		</Button>
	);
}

/** The panel's own controls: pop out from the side panel, or fold and put back. */
function DockButtons({
	floating,
	act,
}: {
	floating: boolean;
	act: (action: DockAction) => void;
}) {
	if (!floating) {
		return (
			<Button
				aria-label="Pop out chat"
				className={ICON_BUTTON}
				data-mini-chat-focus="sidebar"
				onClick={() => act("popOut")}
				size="icon-sm"
				variant="ghost"
			>
				<PictureInPicture2Icon />
			</Button>
		);
	}
	return (
		<>
			<Button
				aria-label="Minimise chat"
				className={ICON_BUTTON}
				data-mini-chat-focus="open"
				onClick={() => act("collapse")}
				size="icon-sm"
				variant="ghost"
			>
				<ChevronDownIcon />
			</Button>
			<PutBackButton act={act} />
		</>
	);
}

/**
 * The home page's mini chat (signed in; the side panel shows a sign-in card
 * otherwise). A card in the side panel with a channel dropdown, the last
 * messages as compact bubbles and the same composer as the chat page. It
 * pops out into a panel docked bottom right of the window (X's message
 * drawer), folds to a pill and goes back into the side panel. The card is
 * one element whose classes change, so the open channel, its live feed and
 * the draft survive every move. It lives in the side panel, so it is hidden
 * with it (below xl and in the Quiet look).
 */
export function MiniChat() {
	const { act, channelId, dock, setChannelId } = useMiniChatDock();
	// The side panel is in the page below xl and in the Quiet look too, only
	// hidden: open no feed and refresh no list while nobody can see it.
	const root = useRef<HTMLDivElement>(null);
	const shown = useRendered(root);
	const channels = useChatChannels("", { enabled: shown });
	const listed = findChannel(channels.data, channelId);
	const channel = listed ?? channelStub(channelId);
	const floating = dock !== "sidebar";
	const name = channelName(channel);
	// Every dock button replaces itself: land on the matching control of
	// the new state instead of <body>.
	useRefocusOnChange(dock, () =>
		document.querySelector<HTMLElement>(`[data-mini-chat-focus="${dock}"]`)
	);

	return (
		<div ref={root}>
			{floating ? (
				<div className="bg-muted/60 flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
					<p className="text-muted-foreground min-w-0 text-sm">
						Chat is open in the corner.
					</p>
					<Button
						className="shrink-0 rounded-full"
						onClick={() => act("close")}
						size="sm"
						variant="outline"
					>
						Put it back here
					</Button>
				</div>
			) : null}
			{dock === "collapsed" ? (
				<div className="bg-popover fixed right-4 bottom-4 z-40 flex items-center gap-1 rounded-full p-1 shadow-xl">
					<Button
						aria-label={`Open chat: ${name}`}
						className="h-10 gap-2 rounded-full pr-4 pl-1.5"
						data-mini-chat-focus="collapsed"
						onClick={() => act("expand")}
						variant="ghost"
					>
						<ChannelAvatar channel={channel} size="sm" />
						<span className="text-[15px] font-bold">Chat · {name}</span>
					</Button>
					<PutBackButton act={act} />
				</div>
			) : null}
			<section
				aria-label="Chat"
				className={cn(
					"flex flex-col overflow-hidden",
					floating
						? "bg-popover fixed right-4 bottom-4 z-40 h-[520px] max-h-[calc(100svh-2rem)] w-[380px] rounded-3xl shadow-2xl"
						: "bg-muted/60 h-[440px] rounded-2xl",
					dock === "collapsed" && "hidden"
				)}
				data-mini-chat={dock}
			>
				<header className="flex items-center gap-1.5 px-3 pt-3 pb-1.5">
					<h2 className="font-display mr-1 pl-1 text-[22px] leading-none font-extrabold uppercase">
						Chat
					</h2>
					<div className="min-w-0 flex-1">
						<ChannelPicker
							channels={channels}
							onPick={(picked) => setChannelId(picked.id)}
							value={channel}
						/>
					</div>
					<Button
						aria-label="Open in Chat"
						className={ICON_BUTTON}
						nativeButton={false}
						render={<Link href={chatHref(channelId) as Route} />}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowUpRightIcon />
					</Button>
					<DockButtons act={act} floating={floating} />
				</header>
				{shown ? (
					<ChannelView
						channel={listed}
						channelId={channelId}
						key={channelId}
						variant="mini"
					/>
				) : null}
			</section>
		</div>
	);
}
