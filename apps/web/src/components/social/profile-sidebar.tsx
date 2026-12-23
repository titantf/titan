import type { TrophyShelf } from "@hype/contracts/bounty-head";
import type { Couple } from "@hype/contracts/chat";
import type { WornLooks } from "@hype/contracts/worn-look";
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

import { adminBadgeOf } from "@/components/admin-xp/rank-badge";
import { TrophyShelfSlot } from "@/components/bounty-heads/trophy-shelf-slot";
import { wornId } from "@/components/flair/flair-model";
import { ItemTile } from "@/components/inventory/item-tile";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { contributorLevelOf } from "@/components/social/contributor-level-chip";
import { donorLevelOf } from "@/components/social/donor-level-chip";
import { FeaturedItemsCard } from "@/components/social/featured-items-card";
import { ProfileBadgesCard } from "@/components/social/profile-badges-card";
import { ProfileCoupleCard } from "@/components/social/profile-couple-card";
import { ProfileMedalsCard } from "@/components/social/profile-medals-lazy";
import { roleLevelsOf } from "@/components/social/role-level-chip";
import { TimeAgo } from "@/components/social/time-ago";
import type { Presence, ProfileView } from "@/components/social/types";
import { WornCardSlot } from "@/components/worn-look/worn-card-slot";
import { steamConnectUrl } from "@/lib/steam-connect";
import { steamProfileUrl } from "./profile-links";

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
					href={steamConnectUrl(presence.serverIp)}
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

/** Left column of the profile (status panel, trophy shelf, badge showcase, badges in 3D with the rebirths, medals earned, status, featured items); the bio sits in the header. */
export function ProfileSidebar({
	couple = null,
	profile,
	trophies = null,
	worn = null,
}: {
	/** Who they are married to (#764); no marriage, no card. */
	couple?: Couple | null;
	profile: ProfileView;
	/** The bounty heads they took (#52); no head, no card. */
	trophies?: TrophyShelf | null;
	/** What they last wore on our servers; no look, no card. */
	worn?: WornLooks | null;
}) {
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
			{couple ? (
				<ProfileCoupleCard couple={couple} steamId={user.steamId} />
			) : null}
			{worn?.looks.length ? (
				<WornCardSlot
					backdrop={wornId(user.flair, "backdrop")}
					name={user.name}
					own={profile.isOwner}
					steamId={user.steamId}
					worn={worn}
				/>
			) : null}
			{trophies?.heads.length ? <TrophyShelfSlot shelf={trophies} /> : null}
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
			<ProfileBadgesCard
				career={user.level}
				isOwner={profile.isOwner}
				lifetimeLevel={profile.stats.lifetimeLevel}
				name={user.name}
				rebirths={profile.stats.rebirths}
				steamId={user.steamId}
			/>
			<ProfileMedalsCard
				adminBadge={adminBadgeOf(profile)}
				career={user.level}
				contributorLevel={contributorLevelOf(profile)}
				donorLevel={donorLevelOf(profile)}
				isOwner={profile.isOwner}
				name={user.name}
				rebirths={user.rebirths}
				roleLevels={roleLevelsOf(profile)}
				steamId={user.steamId}
			/>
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
			<FeaturedItemsCard initial={profile.featuredItems} own={profile.isOwner}>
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
						<Link href={`/workshop/collections?by=${user.steamId}` as Route} />
					}
					size="sm"
					variant="outline"
				>
					Workshop collections
				</Button>
			</FeaturedItemsCard>
		</div>
	);
}
