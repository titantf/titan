import type { FeaturedStatsView } from "@hype/contracts/featured-stats";
import type { FollowCounts } from "@hype/contracts/follows";
import type { MemberCardResponse } from "@hype/contracts/member-card";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarDaysIcon,
	ChartColumnIcon,
	LinkIcon,
	MapPinIcon,
	MessageSquareIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BadgeShelf } from "@/components/achievements/shelf";
import { ProfileAdminXpChip } from "@/components/admin-xp/profile-xp-sources";
import { adminBadgeOf } from "@/components/admin-xp/rank-badge";
import { Flag } from "@/components/core/flag";
import { ViewerDate } from "@/components/core/viewer-date";
import { ProfilePictureChange } from "@/components/flair/avatar-change";
import { PlayerName } from "@/components/flair/player-name";
import { ProfileBanner } from "@/components/flair/profile-banner";
import { GuildTag } from "@/components/guilds/guild-tag";
import { PlayerLevels } from "@/components/progression/player-levels";
import { SeasonRankBadgesLazy } from "@/components/seasons/season-rank-badges-lazy";
import { DiscordIcon, GitHubIcon } from "@/components/site/brand-icons";
import { Prose } from "@/components/site/prose";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { AuthorAvatar, RoleBadge } from "@/components/social/author";
import { ContributorBadge } from "@/components/social/contributor-badge";
import {
	ContributorLevelChip,
	contributorLevelOf,
} from "@/components/social/contributor-level-chip";
import {
	DonorLevelChip,
	donorLevelOf,
} from "@/components/social/donor-level-chip";
import { FollowsYouBadge } from "@/components/social/follow-button";
import { MemberCardBadge } from "@/components/social/member-card/member-card-chip";
import { ProfileViewCounter } from "@/components/social/profile-view-counter";
import {
	RoleLevelChips,
	roleLevelsOf,
} from "@/components/social/role-level-chip";
import type {
	Presence,
	PrivateProfile,
	ProfileLinks,
	ProfileView,
} from "@/components/social/types";
import { StreakChip, StreakFire } from "@/components/streaks/streak-fire";
import { FeaturedStatsHero } from "./featured-stats-hero";
import { FollowCountsLine } from "./follow-counts";
import { ProfileEdit } from "./profile-edit";
import { ProfileFollow } from "./profile-follow";
import { steamProfileUrl } from "./profile-links";
import { ProfileMoreMenu } from "./profile-more-menu";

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

/** One element: the row around it spaces its children apart. */
function Enlisted({ at }: { at: ProfileView["enlisted"]["at"] }) {
	return at ? (
		<span>
			Enlisted on <ViewerDate at={at} /> (2nd Gen)
		</span>
	) : (
		<span>Enlisted sometime very long ago (1st Gen)</span>
	);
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

/** A linked account the owner shows: a small chip with the service's logo. */
const CHIP =
	"inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-foreground text-xs [&_svg]:size-3.5 [&_svg]:shrink-0";

/**
 * The GitHub login (links to github.com) and Discord username the owner
 * chose to show. Only handles, never account ids.
 */
function LinkedAccountChips({ links }: { links: ProfileLinks | undefined }) {
	return (
		<>
			{links?.github ? (
				<a
					aria-label={`GitHub: ${links.github.login}`}
					className={cn(CHIP, "hover:bg-muted")}
					data-profile-link="github"
					href={links.github.url}
					rel="noopener noreferrer nofollow"
					target="_blank"
				>
					<GitHubIcon />
					<span className="truncate">{links.github.login}</span>
				</a>
			) : null}
			{links?.discord ? (
				<span className={CHIP} title="Discord username">
					<DiscordIcon />
					<span className="sr-only">Discord: </span>
					<span className="truncate">{links.discord.username}</span>
				</span>
			) : null}
		</>
	);
}

/** The buttons under the banner: the owner's own, or what a visitor can do. */
function HeaderActions({
	canEdit,
	name,
	own,
	serverIp,
	steamId,
}: {
	canEdit: boolean;
	name: string;
	own: boolean;
	serverIp: string;
	steamId: string;
}) {
	return (
		<div className="flex min-w-0 flex-wrap items-center justify-end gap-2 pt-3">
			{own ? (
				<Button
					nativeButton={false}
					render={<Link href={"/insights" as Route} />}
					size="sm"
					variant="outline"
				>
					<ChartColumnIcon /> Insights
				</Button>
			) : null}
			{canEdit ? (
				<ProfileEdit />
			) : (
				<>
					<ProfileMoreMenu name={name} serverIp={serverIp} steamId={steamId} />
					{/* No direct messages on Titan: a message goes on the player's wall. */}
					<Button
						nativeButton={false}
						render={
							<Link
								href={`/u/${steamId}?tab=comments#profile-tabs` as Route}
								title={`Leave ${name} a message on their profile`}
							/>
						}
						size="sm"
						variant="outline"
					>
						<MessageSquareIcon />
						{/* Icon only on phones, like X, so the row stays one line. */}
						<span className="max-sm:sr-only">Message</span>
					</Button>
					<ProfileFollow name={name} steamId={steamId} />
				</>
			)}
		</div>
	);
}

/**
 * The profile header, laid out like an X profile: the banner across the top,
 * a large round avatar cut into its bottom edge on the left, the actions on
 * the right under the banner, then name, handle, bio, details and counts.
 */
export function ProfileHeader({
	card,
	data,
	featured,
	follows,
	streak = 0,
}: {
	/** The Titan 3 player card (#967); "not numbered yet" until a number. */
	card?: MemberCardResponse | null;
	data: ProfileView | PrivateProfile;
	/** The featured stats tiles (#963), null when they could not be loaded. */
	featured?: FeaturedStatsView | null;
	/** Follower and following counts, null when they could not be loaded. */
	follows: FollowCounts | null;
	/** Days played in a row, ending today or yesterday (the year of play). */
	streak?: number;
}) {
	const { user } = data;
	const view = "stats" in data ? data : null;
	const adminBadge = adminBadgeOf(data);
	const contributorLevel = contributorLevelOf(view);
	const donorLevel = donorLevelOf(view);
	const roleLevels = roleLevelsOf(view);
	const who = view?.isOwner ? "You" : user.name;
	const presence = view?.presence;
	const face = (
		<AuthorAvatar
			author={user}
			className="size-20 sm:size-24 md:size-32"
			context="profile"
		/>
	);
	return (
		// Edge to edge on phones, like X; a rounded banner from md up.
		<header className="-mx-[calc(1rem+var(--page-side,0rem))] md:mx-0">
			{view?.isOwner ? null : <ProfileViewCounter steamId={user.steamId} />}
			<ProfileBanner
				background={view?.background}
				className="h-32 sm:h-44 md:h-56 md:rounded-xl"
				flair={user.flair}
				preload
				steamId={user.steamId}
			/>
			{/* From md up the banner has round corners: the header's content sits
			    further in, so the avatar's ring cuts the banner's straight bottom
			    edge and not its corner. */}
			<div className="px-[calc(1rem+var(--page-side,0rem))] md:px-8">
				<div className="flex items-start justify-between gap-3">
					<div
						className={cn(
							"relative -mt-11 shrink-0 rounded-full p-1 sm:-mt-[3.25rem] md:-mt-[4.375rem] md:p-1.5",
							PAGE_FILL
						)}
					>
						<StreakFire days={streak}>
							{view?.isOwner ? (
								// Your own picture changes it (#434, #1335).
								<ProfilePictureChange name={user.name} steamId={user.steamId}>
									{face}
								</ProfilePictureChange>
							) : (
								face
							)}
						</StreakFire>
						{presence ? (
							<span
								className={cn(
									// z-20: above StreakFire's z-10 avatar layer (#985)
									"absolute right-1 bottom-1 z-20 rounded-full p-[3px] md:right-2.5 md:bottom-2.5",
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
					<HeaderActions
						canEdit={Boolean(view?.canEdit)}
						name={user.name}
						own={Boolean(view?.isOwner)}
						serverIp={presence?.serverIp ?? ""}
						steamId={user.steamId}
					/>
				</div>
				<div className="mt-3 min-w-0 space-y-3">
					<div className="min-w-0">
						<h1 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-2xl leading-tight tracking-tight">
							<GuildTag guild={view?.guild} link />
							<PlayerName
								birthday={user.birthday}
								context="profile"
								flair={user.flair}
								nameColor={user.nameColor}
								steamId={user.steamId}
								tags={user.tags}
								title={user.title}
							>
								{user.name}
							</PlayerName>
							<RoleBadge badge={user.badge} />
							<ContributorBadge contributor={view?.contributor} />
							<SeasonRankBadgesLazy steamId={user.steamId} />
							<StreakChip author={user} days={streak} />
							<FollowsYouBadge steamId={user.steamId} />
						</h1>
						{user.username ? (
							<p className="text-muted-foreground text-sm">@{user.username}</p>
						) : null}
					</div>
					{/* Career, season and collector levels, then a staff member's
					    admin rank and level from admin XP (#1164, #1203) and the
					    contributor level from GitHub work, the donor level (#676)
					    and Hero, YouTube and Twitch levels (#1431). A private
					    profile shows only the career level. */}
					<PlayerLevels
						career={user.level}
						extra={
							adminBadge ||
							contributorLevel ||
							donorLevel ||
							roleLevels.length > 0 ? (
								<span className="flex max-w-full flex-wrap gap-1.5">
									<ProfileAdminXpChip badge={adminBadge} who={who} />
									<ContributorLevelChip level={contributorLevel} who={who} />
									<DonorLevelChip level={donorLevel} who={who} />
									<RoleLevelChips levels={roleLevels} who={who} />
								</span>
							) : null
						}
						name={user.name}
						rebirths={user.rebirths}
						steamId={view ? user.steamId : null}
					/>
					{/* Up to six stats the player picked (#963), keyed by player so a
					    picker open on one profile closes on the next. */}
					{view ? (
						<FeaturedStatsHero
							initial={featured ?? null}
							key={user.steamId}
							own={view.isOwner}
							steamId={user.steamId}
						/>
					) : null}
					{view?.bio.html ? (
						<div data-profile-bio="">
							<Prose className="max-w-2xl" html={view.bio.html} />
						</div>
					) : null}
					<p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-sm">
						<MemberCardBadge card={card} own={Boolean(view?.isOwner)} />
						{view?.country ? (
							<Meta
								icon={
									view.countryCode ? (
										<Flag code={view.countryCode} />
									) : (
										<MapPinIcon />
									)
								}
							>
								{view.country}
							</Meta>
						) : null}
						{view ? (
							<Meta icon={<CalendarDaysIcon />}>
								<Enlisted at={view.enlisted.at} />
							</Meta>
						) : null}
						{view?.customUrl ? (
							<Meta icon={<LinkIcon />}>
								<Link
									className={LINK}
									data-profile-link="custom"
									href={`/profiles/${view.customUrl}` as Route}
								>
									titan.tf/profiles/{view.customUrl}
								</Link>
							</Meta>
						) : null}
						<Meta icon={<SteamIcon />}>
							<a
								className={LINK}
								data-profile-link="steam"
								href={steamProfileUrl(user.steamId)}
								rel="noopener noreferrer"
								target="_blank"
							>
								Steam profile
							</a>
						</Meta>
						<LinkedAccountChips links={view?.links} />
					</p>
					{/* Keyed by player: an open list closes on the next profile. */}
					<FollowCountsLine
						initial={follows ?? undefined}
						key={user.steamId}
						listable={Boolean(view)}
						name={user.name}
						steamId={user.steamId}
					/>
					{view ? (
						<BadgeShelf
							levels={{ adminBadge, contributorLevel, donorLevel, roleLevels }}
							profile={view}
							steamId={user.steamId}
						/>
					) : null}
				</div>
			</div>
		</header>
	);
}
