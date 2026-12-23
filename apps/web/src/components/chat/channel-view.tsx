"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { ChatChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";

import { ChannelHeader } from "./channel-header";
import { channelStub } from "./channel-identity";
import { SAMPLE_ENTRIES } from "./chat-samples";
import { Composer } from "./composer";
import { MessageList } from "./message-list";
import { newMessagesLabel, withDivider } from "./unread";
import { useChannelFeed } from "./use-channel-feed";

/** Closer to the bottom than this (px), the list follows new messages. */
const AT_BOTTOM = 40;
/** Scrolled up further than this (px), "Jump to latest" shows. */
const SCROLLED_UP = 200;
/** Room left above the divider when the list scrolls to it (px). */
const DIVIDER_GAP = 16;

/**
 * Where the list scrolls to put the "New messages" divider at the top, or
 * null when there is no divider or the unread lines fit on screen anyway
 * (scrolling to the bottom shows the divider too).
 */
function dividerTop(el: HTMLElement): number | null {
	const divider = el.querySelector<HTMLElement>("[data-unread-divider]");
	if (!divider) {
		return null;
	}
	const top =
		divider.getBoundingClientRect().top -
		el.getBoundingClientRect().top +
		el.scrollTop -
		DIVIDER_GAP;
	return top < el.scrollHeight - el.clientHeight ? Math.max(top, 0) : null;
}

/** The way down: blue with the count while unread messages wait below. */
function JumpToLatest({
	count,
	onClick,
}: {
	count: number;
	onClick: () => void;
}) {
	return (
		<Button
			className={cn(
				"absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md",
				count > 0 ? "bg-brand text-brand-foreground hover:bg-brand/85" : null
			)}
			onClick={onClick}
			size="sm"
			variant="secondary"
		>
			<ChevronDownIcon />
			{count > 0 ? newMessagesLabel(count) : "Jump to latest"}
		</Button>
	);
}

/**
 * One open chat channel: header, history, live updates and the composer.
 * `variant="page"` is the chat page's conversation pane (X-style header,
 * full-size bubbles); `variant="mini"` is the home page's mini chat (its
 * card has its own header, bubbles and composer are compact). `channel` is
 * the list's entry for the live numbers; null until the list has it.
 */
export function ChannelView({
	aboveComposer,
	channelId,
	channel,
	variant = "page",
	onBack,
}: {
	/** Between the messages and the message box: the sponsor line (#99). */
	aboveComposer?: ReactNode;
	channelId: string;
	channel: ChatChannel | null;
	variant?: "page" | "mini";
	onBack?: () => void;
}) {
	const { data: me } = useMe();
	const canModerate = hasRole(roleOf(me), "mod");
	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const stickToBottom = useRef<boolean>(true);
	const prependAnchor = useRef<number | null>(null);
	const atBottom = useCallback(() => stickToBottom.current, []);

	const feed = useChannelFeed(channelId, atBottom);
	const { entries, open, ready } = feed;
	const { anchor, count, markSeen, returning, showDivider } = feed.unread;
	const size = variant === "mini" ? "compact" : "default";
	const [offBottom, setOffBottom] = useState(false);
	const [scrolledUp, setScrolledUp] = useState(false);
	const lines = useMemo(() => withDivider(entries, anchor), [entries, anchor]);

	// Keep pinned to the bottom when already there; keep position when
	// prepending. Unread lines that came in while the page was hidden (or
	// were new when the channel opened) and do not fit below the divider:
	// show the divider at the top instead, so reading starts there.
	// `returning`: the catch-up read after coming back is in.
	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || returning || lines.length === 0) {
			return;
		}
		if (prependAnchor.current !== null) {
			el.scrollTop = el.scrollHeight - prependAnchor.current;
			prependAnchor.current = null;
			return;
		}
		if (!stickToBottom.current) {
			return;
		}
		const top = showDivider.current ? dividerTop(el) : null;
		if (top !== null) {
			showDivider.current = false;
			stickToBottom.current = false;
			el.scrollTop = top;
			// No scroll event when the list was already there.
			setOffBottom(true);
			setScrolledUp(
				el.scrollHeight - el.scrollTop - el.clientHeight > SCROLLED_UP
			);
			return;
		}
		el.scrollTop = el.scrollHeight;
		markSeen();
	}, [lines, markSeen, returning, showDivider]);

	// Avatars, emotes and the window itself change size after the messages
	// land: stay on the newest message while the reader is at the bottom.
	useEffect(() => {
		const el = scroller.current;
		const body = content.current;
		if (!(el && body) || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(() => {
			if (stickToBottom.current) {
				el.scrollTop = el.scrollHeight;
			}
		});
		observer.observe(el);
		observer.observe(body);
		return () => observer.disconnect();
	}, []);

	const onScroll = () => {
		const el = scroller.current;
		if (!el) {
			return;
		}
		const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
		stickToBottom.current = distance < AT_BOTTOM;
		setOffBottom(distance >= AT_BOTTOM);
		setScrolledUp(distance > SCROLLED_UP);
		if (stickToBottom.current) {
			// Read down to the newest line: the divider stays where it is.
			markSeen();
		}
	};

	const scrollToBottom = () => {
		const el = scroller.current;
		el?.scrollTo({ behavior: scrollBehavior(), top: el.scrollHeight });
	};

	// Unread messages below the view, or scrolled well up: offer the way down.
	const showJump = scrolledUp || (offBottom && count > 0);

	const loadOlder = () =>
		feed.loadOlder(() => {
			const el = scroller.current;
			prependAnchor.current = el ? el.scrollHeight - el.scrollTop : null;
		});

	const removeMessage = useMutation({
		mutationFn: (id: string) => api.delete(`/api/chat/messages/${id}`),
		onError: (error) => toast.error(error.message),
		onSuccess: (_data, id) => feed.removeEntry(id),
	});
	// Stable (TanStack keeps `mutate` the same), so the memoized list does not
	// draw every message again on each render of this view.
	const deleteMessage = removeMessage.mutate;

	// The live list (stream and polls keep it current), not the first load's.
	const { players } = feed;
	// The list's live numbers, with the name and map from the open call
	// until the list has this channel (a `?channel=` link).
	const base = channel ?? channelStub(channelId);
	const shown: ChatChannel = {
		...base,
		map: base.map || open.data?.channel.map || "",
		name: base.name || open.data?.channel.name || "",
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{variant === "page" ? (
				<ChannelHeader channel={shown} onBack={onBack} players={players} />
			) : null}

			<div className="relative min-h-0 flex-1">
				{/*
				 * `relative`: the names and times for screen readers inside the
				 * messages are absolutely placed. Without it they sit outside this
				 * scroller and make the whole page as tall as the history.
				 */}
				<div
					className="scroll-fade-t relative h-full overflow-y-auto overscroll-contain"
					onScroll={onScroll}
					ref={scroller}
				>
					<div
						className={cn(
							size === "compact"
								? "space-y-3 px-3 py-3"
								: "space-y-4 px-4 py-4 md:px-6"
						)}
						ref={content}
					>
						{open.isError && !ready ? (
							<QueryError
								error={open.error}
								onRetry={() => open.refetch()}
								title="Could not join this channel"
							/>
						) : null}
						{ready && feed.hasMore ? (
							<div className="flex justify-center">
								<Button
									className="rounded-full"
									disabled={feed.loadingOlder}
									onClick={loadOlder}
									size="sm"
									variant="outline"
								>
									{feed.loadingOlder ? <Spinner /> : <HistoryIcon />} Older
									messages
								</Button>
							</div>
						) : null}
						{ready && entries.length === 0 ? (
							<p className="py-10 text-center text-muted-foreground text-sm">
								No messages yet. Say hi!
							</p>
						) : null}
						{/*
						 * The skeleton only while the first read is out: wrapped around
						 * the loaded list it measured every new line again and held the
						 * page up for seconds on a busy channel.
						 */}
						{open.isPending ? (
							<SkeletonOf
								data={null}
								label="Loading messages"
								sample={SAMPLE_ENTRIES}
							>
								{(rows) => (
									<MessageList
										canModerate={false}
										emotes={feed.emotes}
										entries={rows}
										onDelete={deleteMessage}
										showServer={channelId === GLOBAL_CHANNEL}
										size={size}
									/>
								)}
							</SkeletonOf>
						) : (
							<MessageList
								canModerate={canModerate}
								emotes={feed.emotes}
								entries={lines}
								onDelete={deleteMessage}
								showServer={channelId === GLOBAL_CHANNEL}
								size={size}
							/>
						)}
					</div>
				</div>
				{showJump ? (
					<JumpToLatest count={count} onClick={scrollToBottom} />
				) : null}
			</div>

			{/*
			 * Live chat plug points (Engineer's work lands here, not in the
			 * Composer): `onType={signalTyping}` for the typing signal and
			 * `status={ready ? <ChannelStatus status={feed.status} typists={feed.typists} /> : null}`
			 * for the row above the message box.
			 */}
			{aboveComposer}
			<Composer
				channelId={channelId}
				disabled={!ready}
				onSent={(data) => {
					stickToBottom.current = true;
					feed.appendOwn(data.item, data.emotes);
				}}
				size={size}
			/>
		</div>
	);
}
