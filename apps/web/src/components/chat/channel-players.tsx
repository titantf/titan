"use client";

import type { ChatAuthor } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { UsersIcon } from "lucide-react";

import { AuthorAvatar, AuthorName } from "./author";

/**
 * Header button of an open channel: how many players are in it, and who
 * (a popover list linking to each profile).
 */
export function ChannelPlayers({ players }: { players: ChatAuthor[] }) {
	const count = players.length;
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						aria-label={`${count} player${count === 1 ? "" : "s"} in this channel`}
						className="rounded-full"
						size="sm"
						type="button"
						variant="ghost"
					/>
				}
			>
				<UsersIcon /> {count}
			</PopoverTrigger>
			<PopoverContent align="end" className="w-72 p-0">
				<p className="px-3 pt-3 text-sm font-bold">In this channel</p>
				{count === 0 ? (
					<p className="text-muted-foreground px-3 pb-3 text-sm">
						Nobody is currently in this channel.
					</p>
				) : (
					<ScrollArea className="max-h-80">
						<ul className="space-y-1 px-3 pb-3">
							{players.map((player) => (
								<li
									className="flex items-center gap-2.5 py-1"
									key={player.steamId}
								>
									<AuthorAvatar author={player} size="sm" />
									<AuthorName author={player} className="min-w-0 truncate" />
								</li>
							))}
						</ul>
					</ScrollArea>
				)}
			</PopoverContent>
		</Popover>
	);
}
