"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { UsersIcon } from "lucide-react";
import { useRef, useState } from "react";

import {
	type FriendPlaying,
	friendsPlaying,
	useFollowingIds,
} from "@/components/home-widgets/widgets/friends";
import { PlayerRole } from "@/components/player/player-level";
import { announceJoin } from "@/components/servers/announce-join";
import { useGoToParty } from "@/components/servers/party/use-party";
import { PlayerLink } from "@/components/social/profile-hover";
import { countLabel } from "@/lib/format";
import { PlayerFace } from "../player-faces";
import type { ServerView } from "../types";
import { serverName } from "../utils";
import "@/servers-list.css";

/** Faces on the stage's button; the list behind it has everyone. */
const FACES = 3;

function FriendRow({ row }: { row: FriendPlaying }) {
	const { player, server } = row;
	const name = serverName(server);
	const map = server.state?.mapName;
	const place = map ? `${name} · ${map}` : name;
	return (
		<li className="flex items-center gap-3 rounded-xl bg-foreground/5 p-2.5">
			<PlayerFace player={player} size="lg" />
			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-1.5">
					<PlayerLink
						className="min-w-0 truncate font-semibold text-sm hover:underline"
						steamId={player.steamId}
					>
						{player.name}
					</PlayerLink>
					<PlayerRole marks steamId={player.steamId} />
				</div>
				<p className="truncate text-muted-foreground text-sm">{place}</p>
			</div>
			<a
				aria-label={`Join ${player.name} on ${name}`}
				className={buttonVariants({ size: "lg" })}
				href={server.connectUrl}
				onClick={announceJoin}
			>
				Join
			</a>
		</li>
	);
}

/**
 * Your people on the stage (#994): how many of the players you follow are on
 * a server now, with their faces, and the list with Join behind it (a bottom
 * drawer on a phone, dialog.tsx). With nobody on, it starts a party instead.
 */
export function FriendsPlaying({
	servers,
	steamId,
}: {
	servers: readonly ServerView[];
	/** The signed-in player. */
	steamId: string;
}) {
	const [open, setOpen] = useState(false);
	const popupRef = useRef<HTMLDivElement>(null);
	const party = useGoToParty();
	const following = useFollowingIds(steamId);
	if (following.isPending) {
		return null;
	}
	const friends = friendsPlaying(following.data ?? [], { servers });
	if (friends.length === 0 && !open) {
		return (
			<button
				className="playlist-all"
				disabled={party.busy}
				onClick={party.press}
				type="button"
			>
				<UsersIcon aria-hidden="true" className="size-4" />
				{party.label}
			</button>
		);
	}
	return (
		<>
			<button
				className="playlist-all"
				onClick={() => setOpen(true)}
				type="button"
			>
				<span aria-hidden="true" className="flex -space-x-2">
					{friends.slice(0, FACES).map(({ player }) => (
						<PlayerFace key={player.steamId} player={player} size="sm" />
					))}
				</span>
				{countLabel(friends.length, "friend")} playing
			</button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent
					className="sm:max-w-md"
					// Focus the window itself. The first control inside is a player's
					// name, and focus opens their profile card over the list.
					initialFocus={popupRef}
					ref={popupRef}
				>
					<DialogHeader>
						<DialogTitle>Friends playing</DialogTitle>
						<DialogDescription>
							Players you follow who are on a Titan server now.
						</DialogDescription>
					</DialogHeader>
					{friends.length > 0 ? (
						<ul className="grid gap-2">
							{friends.map((row) => (
								<FriendRow key={row.player.steamId} row={row} />
							))}
						</ul>
					) : (
						<p className="text-muted-foreground text-sm">
							They have all left. Start a party and they can join you.
						</p>
					)}
					<Button
						busy={party.busy}
						onClick={() => {
							setOpen(false);
							party.press();
						}}
						size="lg"
						variant="secondary"
					>
						{party.label}
					</Button>
				</DialogContent>
			</Dialog>
		</>
	);
}
