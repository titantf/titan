import type { FollowCounts } from "@hype/contracts/follows";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarDaysIcon,
	LinkIcon,
	MapPinIcon,
	MessageSquareIcon,
	SettingsIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BadgeShelf } from "@/components/achievements/shelf";
import { PlayerName } from "@/components/flair/player-name";
import { ProfileBanner } from "@/components/flair/profile-banner";
import { GuildTag } from "@/components/guilds/guild-tag";
import { PlayerLevels } from "@/components/progression/player-levels";
import { Prose } from "@/components/site/prose";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { StreakChip, StreakFire } from "@/components/streaks/streak-fire";

import { AuthorAvatar, RoleBadge } from "./author";
import { fmtDate } from "./content-cards";
import { FollowButton, FollowsYouBadge } from "./follow-button";
import { FollowCountsLine } from "./follow-counts";
import { steamProfileUrl } from "./profile-links";
import { ProfileMoreMenu } from "./profile-more-menu";
import type { Presence, PrivateProfile, ProfileView } from "./types";

/**
 * The page's own fill, for rings cut out of the banner. The profile sits
 * straight on the page, so it is the plain background: a tint on top would
 * show the ring as a grey band below the banner.
 */
const PAGE_FILL = "bg-background";

const PRESENCE: Record<Presence["state"], { dot: string; label: string }> = {
	offline: { dot: "bg-muted-foreground/50", label: "Offline" },
	online: { dot: "bg-sky-500", label: "Online on the site" },
	playing: { dot: "bg-emerald-500", label: "Playing" },
};

function presenceLabel(presence: Presence): string {
	return presence.state === "playing" && presence.server
		? `Playing on ${presence.server}`
		: PRESENCE[presence.state].label;
}

function enlistedText(view: ProfileView): string {
	return view.enlisted.at
		? `Enlisted on ${fmtDate(view.enlisted.at)} (2nd Gen)`
		: "Enlisted sometime very long ago (1st Gen)";
}

function Meta({ icon, children }: { icon: ReactNode; children: ReactNode }) {
	return (
		<span className="inline-flex min-w-0 items-center gap-1 [&_svg]:size-4 [&_svg]:shrink-0">
			{icon}
			{children}
		</span>
	);
}

const LINK = "truncate text-primary hover:underline";

/**
 * The profile header, laid out like an X profile: the banner across the top,
 * a large round avatar cut into its bottom edge on the left, the actions on
 * the right under the banner, then name, handle, bio, details and counts.
 */
export function ProfileHeader({
	data,
	follows,
	guildLink,
	streak = 0,
}: {
	data: ProfileView | PrivateProfile;
	/** Follower and following counts, null when they could not be loaded. */
	follows: FollowCounts | null;
	/** The guild tag links to the guild page (false while guilds are off). */
	guildLink: boolean;
	/** Days played in a row, ending today or yesterday (the year of play). */
	streak?: number;
}) {
	const { user } = data;
	const view = "stats" in data ? data : null;
	const presence = view?.presence;
	return (
		// Edge to edge on phones, like X; a rounded banner from md up.
		<header className="-mx-4 md:mx-0">
			<ProfileBanner
				background={view?.background}
				className="h-32 sm:h-44 md:h-56 md:rounded-xl"
				flair={user.flair}
				steamId={user.steamId}
			/>
			{/* From md up the banner has round corners: the header's content sits
			    further in, so the avatar's ring cuts the banner's straight bottom
			    edge and not its corner. */}
			<div className="px-4 md:px-8">
				<div className="flex items-start justify-between gap-3">
					<div
						className={cn(
							"relative -mt-11 shrink-0 rounded-full p-1 sm:-mt-[3.25rem] md:-mt-[4.375rem] md:p-1.5",
							PAGE_FILL
						)}
					>
						<StreakFire days={streak}>
							<AuthorAvatar
								author={user}
								className="size-20 sm:size-24 md:size-32"
								context="profile"
							/>
						</StreakFire>
						{presence ? (
							<span
								className={cn(
									"absolute right-1 bottom-1 rounded-full p-[3px] md:right-2.5 md:bottom-2.5",
									PAGE_FILL
								)}
								title={presenceLabel(presence)}
							>
								<span
									className={cn(
										"block size-3.5 rounded-full md:size-4",
										PRESENCE[presence.state].dot
									)}
								/>
								<span className="sr-only">{presenceLabel(presence)}</span>
							</span>
						) : null}
					</div>
					<div className="flex min-w-0 flex-wrap items-center justify-end gap-2 pt-3">
						{view?.canEdit ? (
							<Button
								nativeButton={false}
								render={<Link href="/settings" />}
								size="sm"
								variant="outline"
							>
								<SettingsIcon /> Edit profile
							</Button>
						) : (
							<>
								<ProfileMoreMenu
									name={user.name}
									serverIp={presence?.serverIp ?? ""}
									steamId={user.steamId}
								/>
								{/* No direct messages on Titan: a message goes on the player's wall. */}
								<Button
									nativeButton={false}
									render={
										<Link
											href={
												`/u/${user.steamId}?tab=comments#profile-tabs` as Route
											}
											title={`Leave ${user.name} a message on their profile`}
										/>
									}
									size="sm"
									variant="outline"
								>
									<MessageSquareIcon />
									{/* Icon only on phones, like X, so the row stays one line. */}
									<span className="max-sm:sr-only">Message</span>
								</Button>
								<FollowButton prompt steamId={user.steamId} />
							</>
						)}
					</div>
				</div>
				<div className="mt-3 min-w-0 space-y-3">
					<div className="min-w-0">
						<h1 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-2xl leading-tight tracking-tight">
							<GuildTag guild={view?.guild} link={guildLink} />
							<PlayerName
								birthday={user.birthday}
								context="profile"
								flair={user.flair}
								nameColor={user.nameColor}
								steamId={user.steamId}
								tags={user.tags}
							>
								{user.name}
							</PlayerName>
							<RoleBadge badge={user.badge} />
							<StreakChip author={user} days={streak} />
							<FollowsYouBadge steamId={user.steamId} />
						</h1>
						{user.username ? (
							<p className="text-muted-foreground text-sm">@{user.username}</p>
						) : null}
					</div>
					{/* Career, season and collector levels. A private profile shows
					    only the career level. */}
					<PlayerLevels
						career={user.level}
						steamId={view ? user.steamId : null}
					/>
					{view?.bio.html ? (
						<Prose className="max-w-2xl" html={view.bio.html} />
					) : null}
					<p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-sm">
						{view?.country ? (
							<Meta icon={<MapPinIcon />}>{view.country}</Meta>
						) : null}
						{view ? (
							<Meta icon={<CalendarDaysIcon />}>{enlistedText(view)}</Meta>
						) : null}
						{view?.customUrl ? (
							<Meta icon={<LinkIcon />}>
								<Link
									className={LINK}
									href={`/profiles/${view.customUrl}` as Route}
								>
									titan.tf/profiles/{view.customUrl}
								</Link>
							</Meta>
						) : null}
						<Meta icon={<SteamIcon />}>
							<a
								className={LINK}
								href={steamProfileUrl(user.steamId)}
								rel="noopener noreferrer"
								target="_blank"
							>
								Steam profile
							</a>
						</Meta>
					</p>
					{/* Keyed by player: an open list closes on the next profile. */}
					<FollowCountsLine
						initial={follows ?? undefined}
						key={user.steamId}
						listable={Boolean(view)}
						name={user.name}
						steamId={user.steamId}
					/>
					{view ? <BadgeShelf profile={view} steamId={user.steamId} /> : null}
				</div>
			</div>
		</header>
	);
}
