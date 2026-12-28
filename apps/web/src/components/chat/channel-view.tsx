"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { ChatChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { channelStub } from "@/components/chat/channel-identity";
import { SAMPLE_ENTRIES } from "@/components/chat/chat-samples";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { ChannelHeader } from "./channel-header";
import { Composer } from "./composer";
import { MessageList } from "./message-list";
import { newMessagesLabel, withDivider } from "./unread";
import { useChannelFeed } from "./use-channel-feed";
import { useChannelScroll } from "./use-channel-scroll";
import { useDrawnLines } from "./use-drawn-lines";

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
	folded = false,
	variant = "page",
	onBack,
}: {
	/** Between the messages and the message box: the sponsor line (#99). */
	aboveComposer?: ReactNode;
	channelId: string;
	channel: ChatChannel | null;
	/** Folded to its pill: the lines go on, but nobody reads them. */
	folded?: boolean;
	variant?: "page" | "mini";
	onBack?: () => void;
}) {
	const { data: me } = useMe();
	const canModerate = hasRole(roleOf(me), "mod");
	const stickToBottom = useRef<boolean>(true);
	const atBottom = useCallback(() => stickToBottom.current, []);

	const feed = useChannelFeed(channelId, atBottom, folded);
	const { entries, open, ready } = feed;
	const { anchor, count } = feed.unread;
	const size = variant === "mini" ? "compact" : "default";
	const lines = useMemo(() => withDivider(entries, anchor), [entries, anchor]);
	const drawing = useDrawnLines(lines);
	const view = useChannelScroll({
		drawing,
		stickToBottom,
		// Folded, the list has no height to scroll: it finds its place when it
		// opens, as after coming back to the page.
		unread: { ...feed.unread, returning: feed.unread.returning || folded },
	});

	// Unread messages below the view, or scrolled well up: offer the way down.
	const showJump = view.scrolledUp || (view.offBottom && count > 0);

	const loadOlder = () => feed.loadOlder(view.beforePrepend);

	const removeMessage = useMutation({
		mutationFn: (id: string) => api.delete(`/api/chat/messages/${id}`),
		onError: (error) => toast.error(error.message),
		// The dialog is gone by now: say that it runs (#1533).
		onMutate: (id) => {
			toast.loading("Deleting the message", { id: `delete-message-${id}` });
		},
		onSettled: (_data, _error, id) => {
			toast.dismiss(`delete-message-${id}`);
		},
		onSuccess: (_data, id) => feed.removeEntry(id),
	});
	/** The message staff asked to delete, until they answer the question. */
	const [deleting, setDeleting] = useState<string | null>(null);

	// The live list (stream and polls keep it current), not the first load's.
	const { players, viewers } = feed;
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
				<ChannelHeader
					channel={shown}
					onBack={onBack}
					players={players}
					viewers={viewers}
				/>
			) : null}

			<div className="relative min-h-0 flex-1">
				{/*
				 * `relative`: the names and times for screen readers inside the
				 * messages are absolutely placed. Without it they sit outside this
				 * scroller and make the whole page as tall as the history.
				 */}
				<div
					className="scroll-fade-t relative h-full overflow-y-auto overscroll-contain"
					onScroll={view.onScroll}
					ref={view.scroller}
					style={view.scrollerStyle}
				>
					<div
						className={cn(
							"flex min-h-full flex-col",
							size === "compact"
								? "space-y-3 px-3 py-3"
								: "space-y-4 px-4 py-4 md:px-6"
						)}
						ref={view.content}
						style={view.contentStyle}
					>
						{open.isError && !ready ? (
							<QueryError
								error={open.error}
								onRetry={() => open.refetch()}
								title="Could not join this channel"
							/>
						) : null}
						{ready && feed.hasMore && drawing.above === 0 ? (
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
										onDelete={setDeleting}
										showServer={channelId === GLOBAL_CHANNEL}
										size={size}
									/>
								)}
							</SkeletonOf>
						) : (
							<MessageList
								canModerate={canModerate}
								emotes={feed.emotes}
								entries={drawing.drawn}
								filling={drawing.filling}
								onDelete={setDeleting}
								showServer={channelId === GLOBAL_CHANNEL}
								size={size}
							/>
						)}
					</div>
				</div>
				{showJump ? (
					<JumpToLatest count={count} onClick={view.scrollToBottom} />
				) : null}
			</div>

			{/*
			 * Live chat plug points (Engineer's work lands here, not in the
			 * Composer): `onType={signalTyping}` for the typing signal and
			 * `status={ready ? <ChannelStatus status={feed.status} typists={feed.typists} /> : null}`
			 * for the row above the message box.
			 */}
			{aboveComposer}
			<ConfirmDialog
				confirmLabel="Delete"
				description="It disappears from the chat for everyone. This can't be undone."
				destructive
				onConfirm={() => {
					if (deleting) {
						removeMessage.mutate(deleting);
					}
				}}
				onOpenChange={(next) => {
					if (!next) {
						setDeleting(null);
					}
				}}
				open={deleting !== null}
				title="Delete this message?"
			/>
			<Composer
				channelId={channelId}
				disabled={!ready}
				onSent={(data) => {
					view.followNewest();
					feed.appendOwn(data.item, data.emotes);
				}}
				size={size}
			/>
		</div>
	);
}
