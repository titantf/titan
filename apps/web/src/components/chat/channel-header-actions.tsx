"use client";

import type {
	ChatAuthor,
	ChatChannel,
	ChatViewers,
} from "@hype/contracts/chat";
import { membersLabel } from "@hype/contracts/chat-view";
import { Button } from "@hype/ui/components/button";
import { GlobeIcon, InfoIcon, UsersIcon } from "lucide-react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { Num } from "@/components/core/num";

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

/**
 * Players button with the count, then how many more read the chat on the
 * website (phones show those only in the list); opens the list of who is in
 * the channel.
 */
export function ChannelPlayersButton({
	players,
	viewers,
}: {
	players: ChatAuthor[];
	viewers?: ChatViewers;
}) {
	const watching = viewers?.count ?? 0;
	const trigger = (
		<Button
			aria-label={membersLabel(players.length, watching)}
			className={`${ICON_BUTTON} h-9 gap-1.5 px-2 tabular-nums md:px-3`}
			variant="ghost"
		/>
	);
	const label = (
		<>
			<UsersIcon aria-hidden="true" />
			<Num value={players.length} />
			{watching > 0 ? (
				<span className="flex items-center gap-1.5 text-muted-foreground max-sm:hidden">
					<GlobeIcon aria-hidden="true" />
					<Num value={watching} />
				</span>
			) : null}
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
					viewers={viewers}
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
