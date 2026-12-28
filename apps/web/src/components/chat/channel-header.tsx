"use client";

import type {
	ChatAuthor,
	ChatChannel,
	ChatViewers,
} from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import { ChannelAvatar } from "@/components/chat/channel-avatar";
import {
	channelName,
	channelSubline,
} from "@/components/chat/channel-identity";
import { ChannelRegion } from "@/components/chat/channel-row";
import { SAMPLE_CHANNEL_NAME } from "@/components/chat/chat-samples";
import { LoadingPart } from "@/components/site/skullet";
import {
	ChannelInfoButton,
	ChannelPlayersButton,
} from "./channel-header-actions";

/**
 * The open conversation's header, like X's: the round avatar, the name in
 * bold with the region beside it where it fits, the map under it where X shows
 * the handle, and icon buttons on the right (players, details). Where the list
 * is not beside it (CHAT_VIEW), "Back to channels" comes first.
 */
export function ChannelHeader({
	channel,
	players,
	viewers,
	onBack,
}: {
	channel: ChatChannel;
	players: ChatAuthor[];
	/** Who reads a server's chat on the website; none in Global. */
	viewers?: ChatViewers;
	onBack?: () => void;
}) {
	const name = channelName(channel);
	return (
		<header className="flex items-center gap-1 px-1.5 py-3 md:gap-3 md:px-5">
			{onBack ? (
				<Button
					aria-label="Back to channels"
					className="rounded-full md:hidden md:@max-[40rem]/chat:inline-flex"
					onClick={onBack}
					size="icon-lg"
					variant="ghost"
				>
					<ArrowLeftIcon />
				</Button>
			) : null}
			<ChannelAvatar channel={channel} size="md" />
			<div className="min-w-0 flex-1 max-md:mx-1.5">
				{/* A `?channel=` link opens before the list has the name. */}
				<LoadingPart label="Loading the channel name" loading={!name}>
					{/* One line high: a region with no room beside the name wraps out of sight, so phones keep the whole name. */}
					<div className="flex h-[1lh] flex-wrap items-baseline gap-1.5 overflow-hidden text-[17px] leading-tight">
						<h2 className="max-w-full truncate font-bold">
							{name || SAMPLE_CHANNEL_NAME}
						</h2>
						<ChannelRegion channel={channel} />
					</div>
				</LoadingPart>
				<p className="truncate text-muted-foreground text-sm">
					{channelSubline(channel)}
				</p>
			</div>
			<ChannelPlayersButton players={players} viewers={viewers} />
			<ChannelInfoButton channel={channel} />
		</header>
	);
}
