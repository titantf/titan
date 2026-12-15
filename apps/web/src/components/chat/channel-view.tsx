"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { ChatChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { ChannelHeader } from "./channel-header";
import { channelStub } from "./channel-identity";
import { SAMPLE_ENTRIES } from "./chat-samples";
import { Composer } from "./composer";
import { MessageList } from "./message-list";
import { useChannelFeed } from "./use-channel-feed";

/** Distance from the bottom (px) beyond which "Scroll to bottom" shows (legacy 600). */
const FAR_FROM_BOTTOM = 600;

/**
 * One open chat channel: header, history, live updates and the composer.
 * `variant="page"` is the chat page's conversation pane (X-style header,
 * full-size bubbles); `variant="mini"` is the home page's mini chat (its
 * card has its own header, bubbles and composer are compact). `channel` is
 * the list's entry for the live numbers; null until the list has it.
 */
export function ChannelView({
	channelId,
	channel,
	variant = "page",
	onBack,
}: {
	channelId: string;
	channel: ChatChannel | null;
	variant?: "page" | "mini";
	onBack?: () => void;
}) {
	const { data: me } = useMe();
	const canModerate = hasRole(me?.user.role, "mod");
	const feed = useChannelFeed(channelId);
	const { entries, open, ready } = feed;
	const size = variant === "mini" ? "compact" : "default";
	const [farFromBottom, setFarFromBottom] = useState(false);

	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const stickToBottom = useRef<boolean>(true);
	const prependAnchor = useRef<number | null>(null);

	// Keep pinned to the bottom when already there; keep position when prepending.
	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || entries.length === 0) {
			return;
		}
		if (prependAnchor.current !== null) {
			el.scrollTop = el.scrollHeight - prependAnchor.current;
			prependAnchor.current = null;
			return;
		}
		if (stickToBottom.current) {
			el.scrollTop = el.scrollHeight;
		}
	}, [entries]);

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
		stickToBottom.current = distance < 40;
		setFarFromBottom(distance > FAR_FROM_BOTTOM);
		if (distance < 4) {
			// Read the new messages: drop the marker after a short delay.
			setTimeout(feed.clearMarker, 2000);
		}
	};

	const scrollToBottom = () => {
		const el = scroller.current;
		el?.scrollTo({ behavior: scrollBehavior(), top: el.scrollHeight });
	};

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

	const hasMarker = entries.some((e) => e.kind === "marker");
	const players = open.data?.players ?? [];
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
					className="relative h-full overflow-y-auto overscroll-contain"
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
						<SkeletonOf
							data={open.isPending ? null : entries}
							label="Loading messages"
							sample={SAMPLE_ENTRIES}
						>
							{(rows) => (
								<MessageList
									canModerate={canModerate}
									emotes={feed.emotes}
									entries={rows}
									onDelete={(id) => removeMessage.mutate(id)}
									showServer={channelId === GLOBAL_CHANNEL}
									size={size}
								/>
							)}
						</SkeletonOf>
					</div>
				</div>
				{farFromBottom ? (
					<Button
						className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md"
						onClick={scrollToBottom}
						size="sm"
						variant="secondary"
					>
						<ChevronDownIcon />
						{hasMarker ? "New messages" : "Scroll to bottom"}
					</Button>
				) : null}
			</div>

			{/*
			 * Live chat plug points (Engineer's work lands here, not in the
			 * Composer): `onType={signalTyping}` for the typing signal and
			 * `status={ready ? <ChannelStatus status={feed.status} typists={feed.typists} /> : null}`
			 * for the row above the message box.
			 */}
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
