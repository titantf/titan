import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PlugIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ItemTile } from "@/components/inventory/item-tile";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { steamProfileUrl } from "./profile-links";
import { TimeAgo } from "./time-ago";
import type { Presence, ProfileView } from "./types";

function PresenceText({ presence }: { presence: Presence }) {
	if (presence.state === "playing") {
		return (
			<>
				<p className="font-medium text-sm">Playing</p>
				<p className="truncate text-muted-foreground text-xs">
					on {presence.country ? `[${presence.country}] ` : ""}
					{presence.server}
				</p>
			</>
		);
	}
	if (presence.state === "online") {
		return (
			<>
				<p className="font-medium text-sm">Online</p>
				<p className="text-muted-foreground text-xs">
					<TimeAgo date={presence.lastSeenWebAt} />
				</p>
			</>
		);
	}
	return (
		<>
			<p className="font-medium text-sm">Offline</p>
			<p className="text-muted-foreground text-xs">
				{presence.lastSeenWebAt ? (
					<>
						last seen <TimeAgo date={presence.lastSeenWebAt} /> on web
					</>
				) : null}
				{presence.lastSeenGameAt ? (
					<>
						{presence.lastSeenWebAt ? ", " : "last seen "}
						<TimeAgo date={presence.lastSeenGameAt} /> in a game
					</>
				) : null}
				{presence.lastSeenWebAt || presence.lastSeenGameAt
					? null
					: "last seen forever ago"}
			</p>
		</>
	);
}

function JoinButton({ presence, name }: { presence: Presence; name: string }) {
	if (!presence.serverIp) {
		return (
			<Button
				disabled
				size="icon-sm"
				title="No game host information available"
				variant="outline"
			>
				<PlugIcon />
			</Button>
		);
	}
	const last = presence.state === "playing" ? "" : "last ";
	return (
		<Button
			nativeButton={false}
			render={
				<a
					aria-label="Join game"
					href={`steam://connect/${presence.serverIp}`}
					title={`Connect to ${name}'s ${last}game at ${presence.serverIp}`}
				/>
			}
			size="icon-sm"
			variant="outline"
		>
			<PlugIcon />
		</Button>
	);
}

const DOT: Record<Presence["state"], string> = {
	offline: "bg-muted-foreground/40",
	online: "bg-sky-500",
	playing: "bg-emerald-500",
};

/** Left column of the profile (status panel, badge showcase, status, featured items); the bio sits in the header. */
export function ProfileSidebar({ profile }: { profile: ProfileView }) {
	const { presence, user } = profile;
	return (
		<div className="space-y-3">
			<Card size="sm">
				<CardContent className="flex items-center gap-3">
					<span
						className={`size-2.5 shrink-0 rounded-full ${DOT[presence.state]}`}
					/>
					<div className="min-w-0 flex-1">
						<PresenceText presence={presence} />
					</div>
					<div className="flex shrink-0 gap-1">
						<JoinButton name={user.name} presence={presence} />
						<Button
							nativeButton={false}
							render={
								<a
									aria-label="Steam profile"
									href={steamProfileUrl(user.steamId)}
									rel="noopener noreferrer"
									target="_blank"
								/>
							}
							size="icon-sm"
							variant="outline"
						>
							<SteamIcon className="size-4" />
						</Button>
					</div>
				</CardContent>
			</Card>
			{profile.badgeShowcase ? (
				<Card size="sm">
					<CardHeader>
						<CardTitle>Badge Showcase</CardTitle>
					</CardHeader>
					<CardContent className="w-24">
						<ItemTile
							item={{
								...profile.badgeShowcase,
								itemId: profile.badgeShowcase.id,
							}}
						/>
					</CardContent>
				</Card>
			) : null}
			<Card size="sm">
				<CardHeader>
					<CardTitle>Status</CardTitle>
				</CardHeader>
				<CardContent>
					{profile.statusText ? (
						<p className="whitespace-pre-line text-sm">{profile.statusText}</p>
					) : (
						<p className="text-muted-foreground text-sm">No status</p>
					)}
				</CardContent>
			</Card>
			<Card size="sm">
				<CardHeader>
					<CardTitle>Featured Items</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					{profile.featuredItems.length === 0 ? (
						<p className="text-muted-foreground text-sm">
							No featured items yet
						</p>
					) : (
						<div className="grid grid-cols-4 gap-1.5">
							{profile.featuredItems.map((item) => (
								<ItemTile
									item={{ ...item, itemId: item.id }}
									key={item.id}
									size="sm"
								/>
							))}
						</div>
					)}
					<div className="flex gap-2">
						<Button
							className="flex-1"
							nativeButton={false}
							render={<Link href={`/inventory/${user.steamId}` as Route} />}
							size="sm"
							variant="outline"
						>
							Inventory
						</Button>
						<Button
							className="flex-1"
							nativeButton={false}
							render={<Link href={`/collection/${user.steamId}` as Route} />}
							size="sm"
							variant="outline"
						>
							Collection
						</Button>
					</div>
					{/* The player's public workshop collections (lists of submissions). */}
					<Button
						className="w-full"
						nativeButton={false}
						render={
							<Link
								href={`/workshop/collections?by=${user.steamId}` as Route}
							/>
						}
						size="sm"
						variant="outline"
					>
						Workshop collections
					</Button>
				</CardContent>
			</Card>
		</div>
	);
}
