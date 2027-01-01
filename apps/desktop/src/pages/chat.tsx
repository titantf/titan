import type { ChatChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { ResizeHandle } from "@hype/ui/components/resize-handle";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useResizablePane } from "@hype/ui/hooks/use-resizable-pane";
import { CHAT_LIST_LIMITS, paneWidthCss } from "@hype/ui/lib/resize";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { WifiOffIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";

import { ChannelList } from "../components/chat-channel-list";
import { Conversation } from "../components/chat-conversation";
import { LoadError, RetryButton } from "../components/load-error";
import { PageBody } from "../components/page";
import { PrivateConversation } from "../components/private-chat";
import { SignInPrompt } from "../components/sign-in-prompt";
import { pollEvery, useActivity } from "../lib/activity";
import { readChatListWidth, writeChatListWidth } from "../lib/chat-list-width";
import { chatPlaceOf } from "../lib/chat-place";
import { failedMessages } from "../lib/chat-store";
import { goTo } from "../lib/nav-history";
import { keys, useAccount } from "../lib/queries";
import { saveChoice, savedText } from "../lib/saved-choice";
import { SIDEBAR_ITEMS } from "../lib/sidebar-items";
import { call } from "../lib/tauri";
import { useNavMarks } from "../lib/use-nav-marks";
import "../lib/typed-chat";

const CHANNELS_POLL_MS = 15_000;
/** Out of focus while TF2 runs (lib/activity.ts, #1101). */
const CHANNELS_QUIET_POLL_MS = 2 * 60_000;

/**
 * Both panes side by side once the page is 560 px wide (the smallest
 * window), the list on a card as on the website; narrower, the list comes
 * first and a channel opens full width with a back button, as on a phone.
 */
const LIST_PANE =
	"relative min-h-0 w-full shrink-0 @min-[560px]:block @min-[560px]:rounded-3xl @min-[560px]:bg-card";
/** Until the player drags the edge (ChatSkeleton has the same widths). */
const LIST_PANE_DEFAULT =
	"@min-[560px]:w-[260px] @min-[760px]:w-[300px] @min-[860px]:w-[340px] @min-[1100px]:w-[372px]";
const LIST_PANE_CHOSEN = "@min-[560px]:w-(--chat-list-width)";
const LIST_PANE_ID = "chat-list";
const HANDLE_SHOWN = "hidden @min-[560px]:block";

const savedWidths = () => window.localStorage;
/** The channel that was open last: it opens again, also after a restart. */
const CHANNEL_KEY = "chat-channel";

/** The channel list's card, as wide as the player dragged it (#1455). */
function ListPane({
	children,
	className,
}: {
	children: ReactNode;
	className: string;
}) {
	const [saved, setSaved] = useState(() => readChatListWidth(savedWidths));
	const { handle, paneRef, width } = useResizablePane({
		limits: CHAT_LIST_LIMITS,
		onSave: (next) => {
			setSaved(next);
			writeChatListWidth(savedWidths, next);
		},
		width: saved,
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
				className={HANDLE_SHOWN}
				controls={LIST_PANE_ID}
				label="Resize channel list"
				placement="gap"
				{...handle}
			/>
		</aside>
	);
}

/** The list and the thread while the first reads are on their way. */
function ChatSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading chat"
			className="flex h-full min-h-0 gap-3"
			role="status"
		>
			<Skeleton className="h-full @min-[1100px]:w-[372px] @min-[560px]:w-[260px] @min-[760px]:w-[300px] @min-[860px]:w-[340px] w-full shrink-0 rounded-3xl" />
			<div className="@min-[560px]:flex hidden flex-1 flex-col justify-end gap-3 p-4">
				<Skeleton className="h-10 w-1/2 rounded-[20px]" />
				<Skeleton className="h-10 w-2/5 rounded-[20px]" />
				<Skeleton className="ml-auto h-10 w-1/3 rounded-[20px]" />
			</div>
		</div>
	);
}

/** Nothing picked yet: one title, one line, one button (the website's). */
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

/** Whether titan.tf has messages the player has not read. */
function useUnread(): boolean {
	const markOf = useNavMarks();
	const row = SIDEBAR_ITEMS.find(({ id }) => id === "chat");
	return row !== undefined && markOf(row).count > 0;
}

/** The list and what is open beside it. */
function ChatPanes({
	channels,
	emotes,
	item,
	me,
}: {
	channels: ChatChannel[];
	/** The pictures of the emotes in the newest messages. */
	emotes: Record<string, string>;
	/** The private chat in the address, if any. */
	item: string | null;
	/** Another account starts anew. */
	me: string;
}) {
	const [selected, setSelected] = useState(() =>
		item ? null : savedText(CHANNEL_KEY)
	);
	const pick = (id: string | null) => {
		setSelected(id);
		saveChoice(CHANNEL_KEY, id);
	};
	const place = chatPlaceOf(item);
	const unread = useUnread();
	// A private chat has an address; a channel is only picked here. Whichever
	// was opened last shows.
	useEffect(() => {
		if (item) {
			setSelected(null);
			saveChoice(CHANNEL_KEY, null);
		}
	}, [item]);
	const openChannel = (id: string) => {
		pick(id);
		if (item) {
			goTo("chat");
		}
	};
	// A channel that went offline (or left the list) closes.
	const current = place
		? null
		: (channels.find((c) => c.id === selected && c.joinable) ?? null);
	let open = <Welcome onStart={() => openChannel(GLOBAL_CHANNEL)} />;
	if (place) {
		open = <PrivateConversation key={`${me} ${item}`} place={place} />;
	} else if (current) {
		open = (
			<Conversation
				channel={current}
				key={current.id}
				onBack={() => pick(null)}
			/>
		);
	}
	return (
		<div className="flex h-full min-h-0 gap-3">
			<ListPane className={current || place ? "hidden" : "block"}>
				<ChannelList
					atMessages={place !== null || unread}
					channels={channels}
					emotes={emotes}
					onSelect={openChannel}
					place={place}
					selected={current?.id ?? null}
				/>
			</ListPane>
			<section
				aria-label="Conversation"
				className={cn(
					"site-chat @min-[560px]:flex min-h-0 min-w-0 flex-1 flex-col",
					current || place ? "flex" : "hidden"
				)}
			>
				{open}
			</section>
		</div>
	);
}

/** `item`: the private chat in the address (lib/chat-place.ts), if any. */
export function ChatPage({ item }: { item: string | null }) {
	const account = useAccount();
	const me = account.data;
	const channelsPoll = pollEvery(
		useActivity(),
		CHANNELS_POLL_MS,
		CHANNELS_QUIET_POLL_MS
	);
	const channels = useQuery({
		enabled: Boolean(me),
		queryFn: () => call("chat_channels"),
		queryKey: keys.chatChannels,
		refetchInterval: channelsPoll,
	});

	// A failed line belongs to the player who wrote it.
	const signedOut = !account.isPending && me === null;
	useEffect(() => {
		if (signedOut) {
			failedMessages.clear();
		}
	}, [signedOut]);

	let content: ReactNode;
	if (account.isPending) {
		content = <ChatSkeleton />;
	} else if (account.isError && me === undefined) {
		content = (
			<Alert role="alert">
				<WifiOffIcon />
				<AlertTitle>Can't reach Titan</AlertTitle>
				<AlertDescription>
					<span className="block">
						Chat needs titan.tf. It opens here once titan.tf answers.
					</span>
					<RetryButton className="mt-3" query={account} />
				</AlertDescription>
			</Alert>
		);
	} else if (!me) {
		content = (
			<div className="flex h-full min-h-0 flex-col items-center overflow-y-auto">
				<SignInPrompt />
			</div>
		);
	} else if (channels.isError && !channels.data) {
		content = (
			<LoadError
				error={channels.error}
				query={channels}
				title="Chat didn't load"
			/>
		);
	} else if (channels.data) {
		content = (
			<ChatPanes
				channels={channels.data.channels}
				emotes={channels.data.emotes}
				item={item}
				me={me.user.id}
			/>
		);
	} else {
		content = <ChatSkeleton />;
	}

	return (
		<>
			{/* The list pane's "Chat" is the visible title, as on the website. */}
			<h1 className="sr-only">Chat</h1>
			<PageBody className="@container flex min-h-0 flex-col overflow-hidden pt-6 pb-6">
				{content}
			</PageBody>
		</>
	);
}
