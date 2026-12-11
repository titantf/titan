"use client";

import type { ChatAuthor, ChatChannel } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { InfoIcon, UsersIcon } from "lucide-react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { formatNumber } from "@/lib/format";

const ICON_BUTTON = "rounded-full text-foreground";

/* The popovers load on the first press of their button. */
const loadPopovers = () => import("./channel-header-popovers");
const preloadPopovers = preloadChunk(loadPopovers);
const ChannelPlayersPopover = lazy(() =>
	loadPopovers().then((m) => ({ default: m.ChannelPlayersPopover }))
);
const ChannelInfoPopover = lazy(() =>
	loadPopovers().then((m) => ({ default: m.ChannelInfoPopover }))
);

/** Players button with the count; opens the list of who is in the channel. */
export function ChannelPlayersButton({ players }: { players: ChatAuthor[] }) {
	const trigger = (
		<Button
			aria-label={`Players in this channel: ${players.length}`}
			className={`${ICON_BUTTON} h-9 gap-1.5 px-3 tabular-nums`}
			variant="ghost"
		/>
	);
	const label = (
		<>
			<UsersIcon aria-hidden="true" />
			{formatNumber(players.length)}
		</>
	);
	return (
		<LazyMenu
			haspopup="dialog"
			popup={
				<ChannelPlayersPopover
					label={label}
					players={players}
					trigger={trigger}
				/>
			}
			preload={preloadPopovers}
			trigger={trigger}
		>
			{label}
		</LazyMenu>
	);
}

/** Info button: where the server is, its map and players, a way to join. */
export function ChannelInfoButton({ channel }: { channel: ChatChannel }) {
	const trigger = (
		<Button
			aria-label="Channel details"
			className={ICON_BUTTON}
			size="icon-lg"
			variant="ghost"
		/>
	);
	return (
		<LazyMenu
			haspopup="dialog"
			popup={<ChannelInfoPopover channel={channel} trigger={trigger} />}
			preload={preloadPopovers}
			trigger={trigger}
		>
			<InfoIcon />
		</LazyMenu>
	);
}
