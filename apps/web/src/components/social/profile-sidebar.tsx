import type { TrophyShelf } from "@hype/contracts/bounty-head";
import type { Couple } from "@hype/contracts/chat";
import {
	orderedSections,
	type ProfileSection,
} from "@hype/contracts/profile-sections";
import type { PlayerTitles } from "@hype/contracts/titles";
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
import { Fragment, type ReactNode } from "react";

import { adminBadgeOf } from "@/components/admin-xp/rank-badge";
import { TrophyShelfSlot } from "@/components/bounty-heads/trophy-shelf-slot";
import { isAway, PresenceDot } from "@/components/core/presence-dot";
import { wornId } from "@/components/flair/flair-model";
import { ItemTile } from "@/components/items/item-tile";
import { JoinLink } from "@/components/servers/join-link";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { contributorLevelOf } from "@/components/social/contributor-level-chip";
import { donorLevelOf } from "@/components/social/donor-level-chip";
import { FeaturedItemsCard } from "@/components/social/featured-items-card";
import { ProfileBadgesCard } from "@/components/social/profile-badges-card";
import { ProfileCoupleCard } from "@/components/social/profile-couple-card";
import { ProfileManiacCard } from "@/components/social/profile-maniac-card";
import { ProfileMedalsCard } from "@/components/social/profile-medals-lazy";
import { ProfileSectionsButton } from "@/components/social/profile-sections-button";
import { ProfileTabLink } from "@/components/social/profile-tab-link";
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
				<p className="font-medium text-sm">
					{isAway(presence) ? "Away" : "Playing"}
				</p>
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
				<JoinLink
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

/** The panel at the top: where they play, and the ways to them. */
function PlayingCard({ profile }: { profile: ProfileView }) {
	const { presence, user } = profile;
	return (
		<Card size="sm">
			<CardContent className="flex items-center gap-3">
				<PresenceDot presence={presence} />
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
	);
}

function BadgeShowcase({
	badge,
}: {
	badge: NonNullable<ProfileView["badgeShowcase"]>;
}) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Badge Showcase</CardTitle>
			</CardHeader>
			<CardContent className="w-24">
				<ItemTile copyId={badge.copyId} item={{ ...badge, itemId: badge.id }} />
			</CardContent>
		</Card>
	);
}

function StatusCard({ text }: { text: string }) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Status</CardTitle>
			</CardHeader>
			<CardContent>
				{text ? (
					<p className="whitespace-pre-line text-sm">{text}</p>
				) : (
					<p className="text-muted-foreground text-sm">No status</p>
				)}
			</CardContent>
		</Card>
	);
}

/**
 * The links under the featured items. Loaded ahead, the inventory and the
 * collection were each read in full only for their title (#1459).
 */
function ItemLinks({ user }: { user: ProfileView["user"] }) {
	return (
		<>
			<div className="flex gap-2">
				<Button
					className="flex-1"
					nativeButton={false}
					render={
						<ProfileTabLink jump steamId={user.steamId} tab="inventory" />
					}
					size="sm"
					variant="outline"
				>
					Inventory
				</Button>
				<Button
					className="flex-1"
					nativeButton={false}
					render={
						<ProfileTabLink jump steamId={user.steamId} tab="collection" />
					}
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
		</>
	);
}

interface SidebarProps {
	/** Their bans on the Ban Board (#433); no ban, no card. */
	bans?: ReactNode;
	/** Who they are married to (#764); no marriage, no card. */
	couple?: Couple | null;
	/** The Maniac titles they hold (#779); none, no card. */
	maniac?: PlayerTitles | null;
	profile: ProfileView;
	/** Your way to the staff team (#1480), on your own profile only. */
	staffProgress?: ReactNode;
	/** The bounty heads they took (#52); no head, no card. */
	trophies?: TrophyShelf | null;
	/** What they last wore on our servers; no look, no card. */
	worn?: WornLooks | null;
}

/** The card of each section; null with nothing to show. */
function sectionCards({
	bans = null,
	couple,
	maniac,
	profile,
	staffProgress = null,
	trophies,
	worn,
}: SidebarProps): Record<ProfileSection, ReactNode> {
	const { user } = profile;
	return {
		"badge-showcase": profile.badgeShowcase ? (
			<BadgeShowcase badge={profile.badgeShowcase} />
		) : null,
		badges: (
			<ProfileBadgesCard
				career={user.level}
				isOwner={profile.isOwner}
				lifetimeLevel={profile.stats.lifetimeLevel}
				name={user.name}
				rebirths={profile.stats.rebirths}
				steamId={user.steamId}
			/>
		),
		bans,
		couple: couple ? (
			<ProfileCoupleCard couple={couple} steamId={user.steamId} />
		) : null,
		"featured-items": (
			<FeaturedItemsCard initial={profile.featuredItems} own={profile.isOwner}>
				<ItemLinks user={user} />
			</FeaturedItemsCard>
		),
		maniac: maniac?.maniac.length ? (
			<ProfileManiacCard
				linkDiscord={maniac.linkDiscord}
				titles={maniac.maniac}
			/>
		) : null,
		medals: (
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
		),
		"staff-progress": staffProgress,
		status: <StatusCard text={profile.statusText} />,
		trophies: trophies?.heads.length ? (
			<TrophyShelfSlot shelf={trophies} />
		) : null,
		worn: worn?.looks.length ? (
			<WornCardSlot
				backdrop={wornId(user.flair, "backdrop")}
				name={user.name}
				own={profile.isOwner}
				steamId={user.steamId}
				worn={worn}
			/>
		) : null,
	};
}

/**
 * Left column of the profile: the Playing card, then every section in the
 * player's own order (#1613), Featured Items first by default; the bio sits in
 * the header.
 */
export function ProfileSidebar(props: SidebarProps) {
	const { profile } = props;
	const cards = sectionCards(props);
	const order = orderedSections(profile.sectionOrder);
	return (
		<div className="space-y-3">
			<PlayingCard profile={profile} />
			{order.map((id) => (
				<Fragment key={id}>{cards[id]}</Fragment>
			))}
			{profile.isOwner ? (
				<ProfileSectionsButton
					empty={order.filter((id) => cards[id] === null)}
					order={order}
				/>
			) : null}
		</div>
	);
}
