"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronDownIcon,
	Maximize2Icon,
	PictureInPicture2Icon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRef } from "react";
import { ChannelAvatar } from "@/components/chat/channel-avatar";
import {
	channelName,
	channelStub,
	chatHref,
} from "@/components/chat/channel-identity";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { useRendered } from "@/hooks/use-rendered";
import { ChannelPicker } from "./channel-picker";
import { ChannelView } from "./channel-view";
import type { Dock, DockAction } from "./mini-chat-dock";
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
 * The home page's mini chat (signed in; the chat widget shows a sign-in card
 * otherwise). A card in the side panel with a channel dropdown, the last
 * messages as compact bubbles and the same composer as the chat page. It
 * pops out into a panel docked bottom right of the window (X's message
 * drawer), folds to a pill and goes back into the side panel.
 *
 * Two places draw it (#1334): `panel` is the home widget, the card itself
 * while docked there and a "Chat is open in the corner" note while popped
 * out; `corner` (CornerMiniChat, in the site layout) is the popped-out
 * panel and its pill, on every page, so popping out keeps the chat open
 * while the player browses. Both read the same remembered dock and channel.
 * The widget lives in the side panel, so it is hidden with it (below xl and
 * in the Quiet look); the corner panel shows on phones too, as a sheet
 * above the phone bar.
 */
export function MiniChat({ place = "panel" }: { place?: "panel" | "corner" }) {
	const { act, channelId, dock, setChannelId } = useMiniChatDock();
	const floating = dock !== "sidebar";
	const drawsPanel = place === "corner" ? floating : !floating;
	// The side panel is in the page below xl and in the Quiet look too, only
	// hidden: open no feed and refresh no list while nobody can see it.
	const root = useRef<HTMLDivElement>(null);
	const shown = useRendered(root);
	const channels = useChatChannels("", { enabled: shown && drawsPanel });
	const listed = findChannel(channels.data, channelId);
	const channel = listed ?? channelStub(channelId);
	const name = channelName(channel);
	// Every dock button replaces itself: land on the matching control of
	// the new state instead of <body>.
	useRefocusOnChange(dock, () =>
		document.querySelector<HTMLElement>(`[data-mini-chat-focus="${dock}"]`)
	);

	// One root element in every state: useRendered watches it from mount.
	return (
		<div ref={root}>
			{place === "panel" && floating ? (
				<div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3">
					<p className="min-w-0 text-muted-foreground text-sm">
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
			{drawsPanel ? (
				<ChatPanel
					act={act}
					channel={channel}
					channelId={channelId}
					channels={channels}
					dock={dock}
					listed={listed}
					name={name}
					setChannelId={setChannelId}
					shown={shown}
				/>
			) : null}
		</div>
	);
}

/** The chat card, or the popped-out panel and its pill. */
function ChatPanel({
	act,
	channel,
	channelId,
	channels,
	dock,
	listed,
	name,
	setChannelId,
	shown,
}: {
	act: (action: DockAction) => void;
	channel: ChatChannel;
	channelId: string;
	channels: ReturnType<typeof useChatChannels>;
	dock: Dock;
	listed: ChatChannel | null;
	name: string;
	setChannelId: (id: string) => void;
	shown: boolean;
}) {
	const floating = dock !== "sidebar";
	return (
		<>
			{dock === "collapsed" ? (
				<div className="fixed right-[calc(0.75rem+var(--corner-shift,0rem))] bottom-[calc(5.5rem+env(safe-area-inset-bottom)+var(--party-room,0rem))] z-40 flex items-center gap-1 rounded-full bg-popover p-1 shadow-xl md:right-[calc(1rem+var(--corner-shift,0rem))] md:bottom-[calc(1rem+var(--party-lift,0rem))]">
					<Button
						aria-label={`Open chat: ${name}`}
						className="h-10 gap-2 rounded-full pr-4 pl-1.5"
						data-mini-chat-focus="collapsed"
						onClick={() => act("expand")}
						variant="ghost"
					>
						<ChannelAvatar channel={channel} size="sm" />
						<span className="font-bold text-[15px]">Chat · {name}</span>
					</Button>
					<PutBackButton act={act} />
				</div>
			) : null}
			<section
				aria-label="Chat"
				className={cn(
					"flex flex-col overflow-hidden",
					floating
						? "fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom)+var(--party-room,0rem))] z-40 h-[min(520px,60svh)] rounded-3xl bg-popover shadow-2xl md:inset-x-auto md:right-[calc(1rem+var(--corner-shift,0rem))] md:bottom-[calc(1rem+var(--party-lift,0rem))] md:h-[520px] md:max-h-[calc(100svh-2rem-var(--party-lift,0rem))] md:w-[380px]"
						: "h-[440px] rounded-2xl bg-muted/60",
					dock === "collapsed" && "hidden"
				)}
				data-mini-chat={dock}
			>
				<header className="flex items-center gap-1.5 px-3 pt-3 pb-1.5">
					<h2 className="mr-1 pl-1 font-display font-extrabold text-[22px] uppercase leading-none">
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
						<Maximize2Icon />
					</Button>
					<DockButtons act={act} floating={floating} />
				</header>
				{shown ? (
					<ChannelView
						channel={listed}
						channelId={channelId}
						folded={dock === "collapsed"}
						key={channelId}
						variant="mini"
					/>
				) : null}
			</section>
		</>
	);
}
