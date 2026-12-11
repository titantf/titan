"use client";

import type { ChatAuthor, ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";

import { LoadingPart } from "@/components/site/skullet";

import { ChannelAvatar } from "./channel-avatar";
import {
	ChannelInfoButton,
	ChannelPlayersButton,
} from "./channel-header-actions";
import { channelName, channelSubline } from "./channel-identity";
import { SAMPLE_CHANNEL_NAME } from "./chat-samples";

/**
 * The open conversation's header, like X's: the round avatar, the name in
 * bold with the map under it where X shows the handle, and icon buttons on
 * the right (players, details). Phones get "Back to channels" first.
 */
export function ChannelHeader({
	channel,
	players,
	onBack,
}: {
	channel: ChatChannel;
	players: ChatAuthor[];
	onBack?: () => void;
}) {
	const name = channelName(channel);
	return (
		<header className="flex items-center gap-3 px-3 py-3 md:px-5">
			{onBack ? (
				<Button
					aria-label="Back to channels"
					className="rounded-full md:hidden"
					onClick={onBack}
					size="icon-lg"
					variant="ghost"
				>
					<ArrowLeftIcon />
				</Button>
			) : null}
			<ChannelAvatar channel={channel} size="md" />
			<div className="min-w-0 flex-1">
				{/* A `?channel=` link opens before the list has the name. */}
				<LoadingPart label="Loading the channel name" loading={!name}>
					<h2 className="truncate font-bold text-[17px] leading-tight">
						{name || SAMPLE_CHANNEL_NAME}
					</h2>
				</LoadingPart>
				<p className="truncate text-muted-foreground text-sm">
					{channelSubline(channel)}
				</p>
			</div>
			<ChannelPlayersButton players={players} />
			<ChannelInfoButton channel={channel} />
		</header>
	);
}
