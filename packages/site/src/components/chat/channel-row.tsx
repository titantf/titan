"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { playedMapName } from "@hype/contracts/map-names";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { useRef, useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { LastMessage } from "@/components/social/messages/chat-row";

import { ChannelAvatar } from "./channel-avatar";
import {
	channelName,
	channelRegion,
	slotsLabel,
	slotsText,
} from "./channel-identity";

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

/** The server's place, small and grey, as "Guild" stands in a guild's row. */
export function ChannelRegion({ channel }: { channel: ChatChannel }) {
	const region = channelRegion(channel);
	return region ? (
		<span className="shrink-0 text-muted-foreground text-xs">
			<span className="sr-only">, </span>
			{region}
		</span>
	) : null;
}

/**
 * The name with the region beside it on one line. A region without room wraps
 * out of sight, so that the name stays whole; the flag on the picture stays.
 */
function NameLine({
	channel,
	className,
	hint = true,
}: {
	channel: ChatChannel;
	className: string;
	/** Off where the row has a hint of its own. */
	hint?: boolean;
}) {
	const name = channelName(channel);
	return (
		<span
			className={cn(
				"flex h-[1lh] min-w-0 flex-1 flex-wrap items-baseline gap-1.5 overflow-hidden",
				className
			)}
		>
			<span
				className="max-w-full truncate font-bold"
				title={hint ? name : undefined}
			>
				{name}
			</span>
			<ChannelRegion channel={channel} />
		</span>
	);
}

/** The newest message, as the rows of Messages show it, then the players. */
function LastLine({
	channel,
	emotes,
}: {
	channel: ChatChannel;
	emotes: Record<string, string>;
}) {
	const { last } = channel;
	return (
		<span className="mt-0.5 flex items-center gap-2">
			<span className="min-w-0 flex-1 truncate text-muted-foreground text-sm">
				{last ? (
					<LastMessage
						emotes={emotes}
						from={last.mine ? "You" : last.author}
						text={last.message}
					/>
				) : (
					"No messages yet"
				)}
			</span>
			<span className="sr-only">, </span>
			<SlotsCount channel={channel} className="text-xs" />
		</span>
	);
}

/** When the newest message was sent, as the rows of Messages show it. */
function LastTime({ channel: { last } }: { channel: ChatChannel }) {
	return last ? (
		<RelativeTime
			className="shrink-0 text-muted-foreground text-xs"
			date={last.at}
			past
			short
			withTitle
		/>
	) : null;
}

/**
 * One channel, laid out like a conversation in Messages (ChatRow): the picture
 * of the server's map with its flag, the name in bold with the region beside
 * it and the newest message's time at the end, the message underneath with
 * players of slots at its end. The map's name shows while the picture is
 * hovered or the row has the keyboard's focus. `compact` is the dropdown option
 * (one line with the players, a tick when picked). Unavailable servers are a
 * inert row in grey with a dimmed picture.
 */
export function ChannelRow({
	channel,
	active,
	emotes,
	onSelect,
	compact = false,
}: {
	channel: ChatChannel;
	active: boolean;
	/** Lowercased emote name → image URL, for the newest message. */
	emotes: Record<string, string>;
	onSelect: (channel: ChatChannel) => void;
	compact?: boolean;
}) {
	const [tip, setTip] = useState(false);
	const picture = useRef<HTMLSpanElement>(null);
	const size = compact ? "sm" : "lg";
	const map = playedMapName(channel.map);
	if (!channel.joinable) {
		return (
			<li
				aria-disabled="true"
				className="flex items-center gap-3 rounded-2xl px-3 py-2.5"
				title="This server is offline"
			>
				{/* Only the picture is faded: faded grey words are too pale to read. */}
				<ChannelAvatar channel={channel} className="opacity-60" size={size} />
				<span className="min-w-0 flex-1">
					<span className="flex">
						<NameLine
							channel={channel}
							className="text-[15px] text-muted-foreground"
							hint={false}
						/>
					</span>
					{compact ? null : (
						<span className="mt-0.5 block truncate text-muted-foreground text-sm">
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
				onBlur={() => setTip(false)}
				onClick={() => onSelect(channel)}
				onFocus={(event) =>
					setTip(event.currentTarget.matches(":focus-visible"))
				}
				type="button"
			>
				<Tooltip onOpenChange={setTip} open={tip && map !== ""}>
					<TooltipTrigger
						render={<span className="shrink-0 rounded-full" ref={picture} />}
					>
						<ChannelAvatar channel={channel} size={size} />
					</TooltipTrigger>
					<TooltipContent anchor={picture}>{map}</TooltipContent>
				</Tooltip>
				<span className="min-w-0 flex-1">
					<span className="flex items-baseline gap-1.5">
						<NameLine
							channel={channel}
							className={compact ? "text-sm" : "text-[15px]"}
						/>
						{map ? <span className="sr-only">, map {map}, </span> : null}
						{compact ? (
							<SlotsCount channel={channel} className="text-xs" />
						) : (
							<LastTime channel={channel} />
						)}
					</span>
					{compact ? null : <LastLine channel={channel} emotes={emotes} />}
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
