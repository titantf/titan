"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { ChannelAvatar } from "./channel-avatar";
import {
	matchesChannel,
	PICKER_SEARCH_ABOVE,
	pickerOrder,
} from "./channel-filters";
import { channelName } from "./channel-identity";
import { ChannelList } from "./channel-list";
import { SearchPill } from "./search-pill";
import type { ChatChannelsQuery } from "./use-chat-channels";

/**
 * The mini chat's server selector: a dropdown of Global, then the servers
 * with players, then the rest, each with its avatar and player count, and
 * a search field once the list is long.
 */
export function ChannelPicker({
	value,
	channels,
	onPick,
}: {
	value: ChatChannel;
	channels: ChatChannelsQuery;
	onPick: (channel: ChatChannel) => void;
}) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const ordered = pickerOrder(channels.data?.channels ?? []);
	const shown = ordered.filter((c) => matchesChannel(c, search));
	const name = channelName(value);

	const pick = (channel: ChatChannel) => {
		onPick(channel);
		setOpen(false);
		setSearch("");
	};

	return (
		<Popover
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setSearch("");
				}
			}}
			open={open}
		>
			<PopoverTrigger
				render={
					<Button
						aria-label={`Channel: ${name}. Change channel`}
						className="h-9 max-w-full min-w-0 gap-1.5 rounded-full pr-2.5 pl-1"
						variant="outline"
					/>
				}
			>
				<ChannelAvatar channel={value} size="sm" />
				<span className="min-w-0 truncate text-sm font-bold">{name}</span>
				<ChevronDownIcon aria-hidden="true" />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-80 gap-2 rounded-2xl p-2">
				{ordered.length > PICKER_SEARCH_ABOVE ? (
					<SearchPill
						className="h-9"
						label="Search servers"
						onChange={setSearch}
						value={search}
					/>
				) : null}
				<div className="max-h-80 overflow-y-auto">
					<ChannelList
						activeId={value.id}
						compact
						empty={
							<p className="text-muted-foreground px-2 py-4 text-center text-sm">
								{search
									? "No server matches that search."
									: "No channels right now. Try again in a minute."}
							</p>
						}
						onSelect={pick}
						query={channels}
						shown={shown}
					/>
				</div>
			</PopoverContent>
		</Popover>
	);
}
