"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { ChannelAvatar } from "./channel-avatar";
import type { ChannelState } from "./channel-identity";
import {
	channelName,
	channelState,
	channelSubline,
	slotsLabel,
	slotsText,
} from "./channel-identity";

const STATE_DOT: Record<ChannelState, string> = {
	empty: "bg-muted-foreground/50",
	filling: "bg-warning",
	playing: "bg-success",
	unavailable: "bg-muted-foreground/30",
};

/** The small state dot. Decorative: the count beside it says the same. */
export function StateDot({ channel }: { channel: ChatChannel }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-block size-2 shrink-0 rounded-full",
				STATE_DOT[channelState(channel)]
			)}
		/>
	);
}

/** "12/24" for the eye, "12 of 24 playing" for screen readers. */
export function SlotsCount({
	channel,
	className,
}: {
	channel: ChatChannel;
	className?: string;
}) {
	return (
		<span
			className={cn("shrink-0 text-muted-foreground tabular-nums", className)}
		>
			<span aria-hidden="true">{slotsText(channel)}</span>
			<span className="sr-only">{slotsLabel(channel)}</span>
		</span>
	);
}

/**
 * One channel, laid out like an X conversation: round avatar, the name in
 * bold, players of slots where X shows the time, the map and a state dot
 * underneath. `compact` is the dropdown option (one line, a tick when
 * picked). Unavailable servers are a dimmed, inert row.
 */
export function ChannelRow({
	channel,
	active,
	onSelect,
	compact = false,
}: {
	channel: ChatChannel;
	active: boolean;
	onSelect: (channel: ChatChannel) => void;
	compact?: boolean;
}) {
	if (!channel.joinable) {
		return (
			<li
				aria-disabled="true"
				className="flex items-center gap-3 rounded-2xl px-3 py-2.5 opacity-60"
				title="This server is offline"
			>
				<ChannelAvatar channel={channel} size={compact ? "sm" : "lg"} />
				<span className="min-w-0 flex-1">
					<span className="block truncate font-bold text-[15px] text-muted-foreground">
						Unavailable
					</span>
					{compact ? null : (
						<span className="block truncate text-muted-foreground text-sm">
							Server is offline
						</span>
					)}
				</span>
			</li>
		);
	}
	return (
		<li>
			<button
				aria-current={active ? "true" : undefined}
				className={cn(
					"flex w-full items-center text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring",
					compact
						? "gap-2.5 rounded-xl px-2 py-1.5"
						: "gap-3 rounded-2xl px-3 py-2.5",
					active && "bg-tint"
				)}
				data-chat-channel
				onClick={() => onSelect(channel)}
				title={channelName(channel)}
				type="button"
			>
				<ChannelAvatar channel={channel} size={compact ? "sm" : "lg"} />
				<span className="min-w-0 flex-1">
					<span className="flex items-baseline justify-between gap-2">
						<span
							className={cn(
								"truncate font-bold",
								compact ? "text-sm" : "text-[15px]"
							)}
						>
							{channelName(channel)}
						</span>
						<SlotsCount
							channel={channel}
							className={compact ? "text-xs" : "text-sm"}
						/>
					</span>
					{compact ? null : (
						<span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground text-sm">
							<StateDot channel={channel} />
							<span className="truncate">{channelSubline(channel)}</span>
						</span>
					)}
				</span>
				{compact ? (
					<CheckIcon
						aria-hidden="true"
						className={cn(
							"size-4 shrink-0 text-brand-text",
							active ? "opacity-100" : "opacity-0"
						)}
					/>
				) : null}
			</button>
		</li>
	);
}
