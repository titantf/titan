import type {
	ChatAuthor,
	ChatChannel,
	ChatViewers,
} from "@hype/contracts/chat";
import { channelName, channelSubline } from "@hype/contracts/chat-view";
import { ChannelAvatar } from "@hype/site/components/chat/channel-avatar";
import { ChannelRegion } from "@hype/site/components/chat/channel-row";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowDownIcon, ArrowLeftIcon, LoaderCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";

import { accountRole } from "../lib/account-role";
import { inFront, useActivity } from "../lib/activity";
import { chatRows } from "../lib/chat";
import { deleteChat, retryChat } from "../lib/chat-send";
import type { FailedMessage } from "../lib/chat-store";
import { useFailedMessages } from "../lib/chat-store";
import { useAccount } from "../lib/queries";
import { errorMessage } from "../lib/tauri";
import { useChatFeed } from "../lib/use-chat-feed";
import {
	FailedBubble,
	MessageBubbles,
	NewMessagesMarker,
	PresenceLine,
} from "./chat-bubbles";
import { MapChangeRow } from "./chat-map-change";
import { ChannelPlayersButton, Composer } from "./chat-parts";
import { RetryButton } from "./load-error";

/** Within this of the bottom the thread follows new lines. */
const FOLLOW_PX = 48;
/** Further than this from the bottom the "scroll to bottom" button shows (as on the website). */
const JUMP_PX = 600;
/** Seconds at the bottom, focused, before the "New messages" marker goes. */
const MARKER_SECONDS = 2;

/** Bubble-shaped placeholders while the first read is on its way. */
function ThreadSkeleton() {
	const rows = [
		{ own: false, width: "w-1/2" },
		{ own: false, width: "w-2/5" },
		{ own: true, width: "w-1/3" },
		{ own: false, width: "w-3/5" },
		{ own: true, width: "w-1/4" },
	];
	return (
		<div
			aria-busy="true"
			aria-label="Loading messages"
			className="flex flex-1 flex-col justify-end gap-3 px-4 pb-2"
			role="status"
		>
			{rows.map((row, i) => (
				<div
					className={cn("flex items-end gap-2", row.own && "justify-end")}
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows
					key={i}
				>
					{row.own ? null : (
						<Skeleton className="size-8 shrink-0 rounded-full" />
					)}
					<Skeleton className={cn("h-10 rounded-[20px]", row.width)} />
				</div>
			))}
		</div>
	);
}

/** Staff roles that may delete chat lines (the server's `requireRole("mod")`). */
const MOD_ROLES = new Set(["admin", "mod", "root"]);

/** Whether the signed-in player is staff (may delete chat lines). */
function useCanModerate(): boolean {
	const me = useAccount().data;
	return me ? MOD_ROLES.has(accountRole(me)) : false;
}

/** The channel's name, region, map and online count; "Back" when the list is hidden. */
function ConversationHeader({
	channel,
	onBack,
	players,
	viewers,
}: {
	channel: ChatChannel;
	onBack?: () => void;
	/** Who is in the channel, once it has loaded. */
	players: ChatAuthor[] | null;
	/** Who reads a server's chat on the website; none in Global. */
	viewers?: ChatViewers;
}) {
	return (
		<header className="flex shrink-0 items-center gap-3 @min-[560px]:px-5 px-3 py-3">
			{onBack ? (
				<Button
					aria-label="Back to channels"
					className="@min-[560px]:hidden rounded-full"
					onClick={onBack}
					size="icon-lg"
					variant="ghost"
				>
					<ArrowLeftIcon />
				</Button>
			) : null}
			<ChannelAvatar channel={channel} size="md" />
			<div className="min-w-0 flex-1">
				{/* The region goes when the name needs the room, as on the website. */}
				<div className="flex h-[1lh] flex-wrap items-baseline gap-1.5 overflow-hidden text-[17px] leading-tight">
					<h2 className="max-w-full truncate font-bold">
						{channelName(channel)}
					</h2>
					<ChannelRegion channel={channel} />
				</div>
				<p className="truncate text-muted-foreground text-sm">
					{channelSubline(channel)}
				</p>
			</div>
			{players ? (
				<ChannelPlayersButton players={players} viewers={viewers} />
			) : null}
		</header>
	);
}

/**
 * One channel's thread, like the website's conversation pane: the header
 * with the online count, the bubbles on the page background (the newest at
 * the bottom, older pages on request, the top line never faded or cut), the
 * player's failed lines kept per channel with Retry, and the message box.
 */
export function Conversation({
	channel,
	onBack,
}: {
	channel: ChatChannel;
	/** Back to the channel list, when the window is too narrow for both. */
	onBack?: () => void;
}) {
	const feed = useChatFeed(channel.id);
	const canModerate = useCanModerate();
	const name = channelName(channel);
	const failed = useFailedMessages(channel.id);
	const client = useQueryClient();
	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const atBottom = useRef<boolean>(true);
	const prepend = useRef<number | null>(null);
	const [farFromBottom, setFarFromBottom] = useState(false);
	const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
	const rows = useMemo(
		() => chatRows(feed.items, feed.events, feed.markerBefore, feed.maps),
		[feed.items, feed.events, feed.markerBefore, feed.maps]
	);

	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || rows.length + failed.length === 0) {
			return;
		}
		if (prepend.current !== null) {
			el.scrollTop += el.scrollHeight - prepend.current;
			prepend.current = null;
		} else if (atBottom.current) {
			el.scrollTop = el.scrollHeight;
		}
	}, [rows, failed]);

	// Late height changes (avatars and emotes loading, the message box
	// growing) keep a thread that was at the bottom at the bottom.
	const { ready } = feed;
	useEffect(() => {
		const el = scroller.current;
		if (!(ready && el) || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(() => {
			if (atBottom.current && prepend.current === null) {
				el.scrollTop = el.scrollHeight;
			}
		});
		observer.observe(el);
		if (content.current) {
			observer.observe(content.current);
		}
		return () => observer.disconnect();
	}, [ready]);

	// The marker goes once the player has been at the bottom, looking, a moment.
	const { clearMarker, markerBefore } = feed;
	const hidden = useActivity() === "hidden";
	useEffect(() => {
		if (!markerBefore || hidden) {
			return;
		}
		let seconds = 0;
		const timer = setInterval(() => {
			const looking = inFront();
			seconds = looking && atBottom.current ? seconds + 1 : 0;
			if (seconds >= MARKER_SECONDS) {
				clearMarker();
			}
		}, 1000);
		return () => clearInterval(timer);
	}, [markerBefore, clearMarker, hidden]);

	const loadOlder = () => {
		prepend.current = scroller.current?.scrollHeight ?? null;
		feed.loadOlder();
	};

	const { olderError } = feed;
	useEffect(() => {
		if (olderError) {
			toast.error(`Couldn't load older messages. ${errorMessage(olderError)}`);
		}
	}, [olderError]);

	const toBottom = () => {
		const el = scroller.current;
		if (el) {
			atBottom.current = true;
			el.scrollTo({ behavior: "smooth", top: el.scrollHeight });
		}
	};

	const resend = (message: FailedMessage) => {
		setRetrying((prev) => new Set(prev).add(message.key));
		retryChat(channel.id, message, client)
			.then(({ emotes, item }) => {
				atBottom.current = true;
				feed.appendOwn(item, emotes);
			})
			.catch(() => undefined)
			.finally(() =>
				setRetrying((prev) => {
					const next = new Set(prev);
					next.delete(message.key);
					return next;
				})
			);
	};

	const { remove } = feed;
	const deleteMessage = useCallback(
		(id: string) => {
			deleteChat(id)
				.then(() => remove(id))
				.catch((error: unknown) =>
					toast.error(`Couldn't delete the message. ${errorMessage(error)}`)
				);
		},
		[remove]
	);

	let body: ReactNode;
	if (feed.open.isError && !feed.ready) {
		body = (
			<div
				className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm"
				role="alert"
			>
				<p className="font-medium">Couldn't load this</p>
				<p className="text-muted-foreground">{errorMessage(feed.open.error)}</p>
				<RetryButton query={feed.open} />
			</div>
		);
	} else if (feed.ready) {
		body = (
			<div className="relative flex min-h-0 flex-1 flex-col">
				<div
					aria-label={`${name} messages`}
					className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-6 pb-2"
					onScroll={(event) => {
						const el = event.currentTarget;
						const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
						atBottom.current = gap < FOLLOW_PX;
						setFarFromBottom(gap > JUMP_PX);
					}}
					ref={scroller}
					role="log"
				>
					<div className="flex shrink-0 grow flex-col" ref={content}>
						{feed.hasMore ? (
							<div className="flex justify-center pb-3">
								<Button
									className="rounded-full"
									disabled={feed.loadingOlder}
									onClick={loadOlder}
									size="sm"
									variant="outline"
								>
									{feed.loadingOlder ? (
										<LoaderCircleIcon
											aria-hidden="true"
											className="animate-spin"
										/>
									) : null}
									Older messages
								</Button>
							</div>
						) : null}
						{rows.length === 0 && failed.length === 0 ? (
							<p className="my-auto py-10 text-center text-muted-foreground text-sm">
								No messages yet. Say hi!
							</p>
						) : (
							<ul className="flex flex-col gap-3">
								{rows.map((row) => {
									if (row.kind === "marker") {
										return <NewMessagesMarker key="marker" />;
									}
									if (row.kind === "presence") {
										return <PresenceLine item={row.item} key={row.item.id} />;
									}
									if (row.kind === "map") {
										return (
											<MapChangeRow
												change={row.change}
												key={`map:${row.change.id}`}
											/>
										);
									}
									return (
										<MessageBubbles
											canModerate={canModerate}
											emotes={feed.emotes}
											group={row.group}
											key={row.group.id}
											onDelete={deleteMessage}
											showServer={channel.kind === "global"}
										/>
									);
								})}
								{failed.map((message) => (
									<FailedBubble
										failed={message}
										key={message.key}
										onRetry={() => resend(message)}
										retrying={retrying.has(message.key)}
									/>
								))}
							</ul>
						)}
					</div>
				</div>
				{farFromBottom ? (
					<Button
						className="absolute bottom-3 left-1/2 h-9 -translate-x-1/2 gap-1.5 rounded-full bg-card px-4 text-foreground shadow-md hover:bg-tint"
						onClick={toBottom}
						size="sm"
						variant="ghost"
					>
						<ArrowDownIcon aria-hidden="true" />
						{feed.markerBefore ? "New messages" : "Scroll to bottom"}
					</Button>
				) : null}
			</div>
		);
	} else {
		body = <ThreadSkeleton />;
	}

	return (
		<section
			aria-label={name}
			className="flex min-w-0 flex-1 flex-col overflow-hidden"
		>
			<ConversationHeader
				channel={channel}
				onBack={onBack}
				players={feed.ready ? feed.players : null}
				viewers={feed.viewers}
			/>
			<div className="relative flex min-h-0 flex-1 flex-col">
				{feed.reconnecting ? (
					<p
						className="absolute top-1 left-1/2 z-10 -translate-x-1/2 rounded-full bg-card px-3 py-1 font-medium text-foreground text-xs shadow-md ring-1 ring-border"
						role="status"
					>
						Reconnecting…
					</p>
				) : null}
				{body}
			</div>
			{feed.ready ? (
				<Composer
					channel={channel.id}
					onFailed={() => {
						atBottom.current = true;
					}}
					onSent={({ emotes, item }) => {
						atBottom.current = true;
						feed.appendOwn(item, emotes);
					}}
				/>
			) : null}
		</section>
	);
}
