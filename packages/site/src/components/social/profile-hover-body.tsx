"use client";

// What the profile hover card shows (profile-hover.tsx): who the player is,
// their levels, a few stats and the follow / view actions. Every field comes
// from the profile API and is left out when the player has none.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { AdminRankBadge, adminBadgeOf } from "@/components/admin-xp/rank-badge";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { Num } from "@/components/core/num";
import { isAway, presenceLabel } from "@/components/core/presence-dot";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLevels } from "@/components/progression/player-levels";
import { SeasonRankBadgesLazy } from "@/components/seasons/season-rank-badges-lazy";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	ContributorLevelChip,
	contributorLevelOf,
} from "./contributor-level-chip";
import { DonorLevelChip, donorLevelOf } from "./donor-level-chip";
import { FeaturedStatsShort } from "./featured-stats";
import { FollowButton } from "./follow-button";
import { useFollowCounts } from "./follow-queries";
import { PlayerCard } from "./player-card";
import { PlayerMarks } from "./player-marks";
import { RoleLevelChips, roleLevelsOf } from "./role-level-chip";
import { RoleMarks } from "./role-mark";
import type {
	AuthorSummary,
	Presence,
	PrivateProfile,
	ProfileView,
} from "./types";

/** One cache entry per player: a second hover opens at once. */
export const profileViewKey = (steamId: string) =>
	["social", "profile", steamId] as const;

function useProfileView(steamId: string) {
	return useQuery({
		queryFn: () =>
			api.get<ProfileView | PrivateProfile>(`/api/social/profiles/${steamId}`),
		queryKey: profileViewKey(steamId),
		retry: false,
		staleTime: 5 * 60_000,
	});
}

/** Plain text of a short markdown bio (links keep their text). */
function plainBio(markdown: string): string {
	return markdown
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[*_`~>#|]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** Where they are now; nothing while they are offline. */
function PresenceLine({ presence }: { presence: Presence }) {
	if (presence.state === "offline") {
		return null;
	}
	return (
		<p
			className={cn(
				"mt-1 text-xs",
				isAway(presence)
					? "text-amber-700 dark:text-amber-400"
					: "text-emerald-700 dark:text-emerald-400"
			)}
		>
			{presence.state === "online" ? "Online now" : presenceLabel(presence)}
		</p>
	);
}

function Identity({
	user,
	view,
}: {
	user: AuthorSummary;
	view: ProfileView | null;
}) {
	return (
		<div className="min-w-0">
			{/* Wraps instead of cutting: tags and a title never push the name out. */}
			<p className="theme-name flex min-w-0 flex-wrap items-center gap-x-1.5">
				<PlayerName
					birthday={user.birthday}
					className="min-w-0 max-w-full font-semibold text-lg [overflow-wrap:anywhere]"
					context="profile"
					flair={user.flair}
					nameColor={user.nameColor}
					steamId={user.steamId}
					tags={user.tags}
					title={user.title}
				>
					{user.name}
				</PlayerName>
				<RoleMarks player={user} />
				{view ? <PlayerMarks player={view} /> : null}
			</p>
			{user.username ? (
				<p className="truncate text-muted-foreground text-xs">
					@{user.username}
				</p>
			) : null}
		</div>
	);
}

function FollowLine({ steamId }: { steamId: string }) {
	const counts = useFollowCounts(steamId);
	if (!counts.data) {
		return null;
	}
	return (
		<p className="mt-2.5 text-muted-foreground text-xs">
			<span className="font-semibold text-foreground tabular-nums">
				<Num value={counts.data.following} />
			</span>{" "}
			Following ·{" "}
			<span className="font-semibold text-foreground tabular-nums">
				<Num value={counts.data.followers} />
			</span>{" "}
			{counts.data.followers === 1 ? "Follower" : "Followers"}
		</p>
	);
}

function Loading() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading profile"
			className="px-4 pb-4"
			role="status"
		>
			<Skeleton className="-mx-4 h-28 rounded-none" />
			<Skeleton className="relative -mt-12 size-20 rounded-full ring-4 ring-popover" />
			<Skeleton className="mt-3 h-4 w-32" />
			<Skeleton className="mt-2 h-3 w-48" />
			<div className="mt-3 grid grid-cols-3 gap-1.5">
				<Skeleton className="h-10 rounded-xl" />
				<Skeleton className="h-10 rounded-xl" />
				<Skeleton className="h-10 rounded-xl" />
			</div>
		</div>
	);
}

export function ProfileHoverBody({
	flair,
	steamId,
}: {
	/** What the player tries on, instead of what they wear: /theme and the preview of the Item Designer. */
	flair?: FlairLoadout;
	steamId: string;
}) {
	const query = useProfileView(steamId);
	const me = useMe().data;
	const href = `/u/${steamId}` as Route;
	if (query.isError) {
		return (
			<p className="p-4 text-muted-foreground text-sm">
				This profile could not be loaded.
			</p>
		);
	}
	if (!query.data) {
		return <Loading />;
	}
	const { data } = query;
	const user = flair ? { ...data.user, flair } : data.user;
	const view = data.viewable === false ? null : (data as ProfileView);
	const status = view
		? view.statusText.trim() || plainBio(view.bio.markdown)
		: "";
	const adminBadge = adminBadgeOf(data);
	const contributorLevel = contributorLevelOf(view);
	const donorLevel = donorLevelOf(view);
	const roleLevels = roleLevelsOf(view);
	return (
		<PlayerCard
			actions={<FollowButton steamId={steamId} />}
			avatar={
				<Link
					aria-label={user.name}
					className="block rounded-full"
					href={href}
					prefetch={false}
				>
					<PlayerPicture
						className="size-20"
						context="profile"
						player={{
							avatar: user.avatar,
							flair: user.flair,
							name: user.name,
							steamId,
						}}
					/>
				</Link>
			}
			background={view?.background}
			flair={user.flair}
			own={me?.user.steamId === steamId}
			steamId={steamId}
		>
			<div className="mt-2">
				<Identity user={user} view={view} />
			</div>
			{view ? <PresenceLine presence={view.presence} /> : null}
			{status ? <p className="mt-2 line-clamp-2">{status}</p> : null}
			{view ? null : (
				<p className="mt-2 text-muted-foreground text-xs">
					This profile is private.
				</p>
			)}
			{/* Admin and role levels with their badges (#1240, #676,
			    #1431), as on the profile header. */}
			<PlayerLevels
				career={user.level}
				className="mt-3"
				extra={
					adminBadge ||
					contributorLevel ||
					donorLevel ||
					roleLevels.length > 0 ? (
						<span className="flex max-w-full flex-wrap gap-1.5">
							{adminBadge ? (
								<BadgeTrigger
									className="inline-flex max-w-full rounded-xl"
									request={{
										source: { badge: adminBadge, kind: "team" },
										who: user.name,
									}}
								>
									<AdminRankBadge badge={adminBadge} variant="level" />
								</BadgeTrigger>
							) : null}
							<ContributorLevelChip level={contributorLevel} who={user.name} />
							<DonorLevelChip level={donorLevel} who={user.name} />
							<RoleLevelChips levels={roleLevels} who={user.name} />
						</span>
					) : null
				}
				name={user.name}
				rebirths={user.rebirths}
				steamId={view ? steamId : null}
			/>
			{/* Past top 100 places (#753), as on the profile header (#808). */}
			{view ? (
				<div className="mt-2 empty:hidden">
					<SeasonRankBadgesLazy badgeClassName="h-8 w-auto" steamId={steamId} />
				</div>
			) : null}
			{/* The first three of the player's featured stats (#963). */}
			{view ? <FeaturedStatsShort className="mt-3" steamId={steamId} /> : null}
			{view ? <FollowLine steamId={steamId} /> : null}
			<Button
				className="mt-3 w-full"
				nativeButton={false}
				render={<Link href={href} prefetch={false} />}
				size="sm"
				variant="secondary"
			>
				View profile
			</Button>
		</PlayerCard>
	);
}
