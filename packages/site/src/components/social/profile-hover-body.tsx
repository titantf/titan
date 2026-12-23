"use client";

// What the profile hover card shows (profile-hover.tsx): who the player is,
// their levels, a few stats and the follow / view actions. Every field comes
// from the profile API and is left out when the player has none.
import { roleMarkOf } from "@hype/contracts/role-marks";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { AdminRankBadge, adminBadgeOf } from "@/components/admin-xp/rank-badge";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { Num } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLevels } from "@/components/progression/player-levels";
import { SeasonRankBadgesLazy } from "@/components/seasons/season-rank-badges-lazy";
import { api } from "@/lib/api-client";
import { ContributorBadge } from "./contributor-badge";
import {
	ContributorLevelChip,
	contributorLevelOf,
} from "./contributor-level-chip";
import { DonorLevelChip, donorLevelOf } from "./donor-level-chip";
import { FeaturedStatsShort } from "./featured-stats";
import { FollowButton } from "./follow-button";
import { useFollowCounts } from "./follow-queries";
import { RoleLevelChips, roleLevelsOf } from "./role-level-chip";
import { RoleMark } from "./role-mark";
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

function presenceText(presence: Presence): string | null {
	if (presence.state === "playing") {
		return presence.server ? `Playing on ${presence.server}` : "Playing now";
	}
	return presence.state === "online" ? "Online now" : null;
}

function Identity({
	contributor,
	user,
}: {
	contributor: ProfileView["contributor"];
	user: AuthorSummary;
}) {
	return (
		<div className="min-w-0">
			<p className="flex min-w-0 items-center gap-1.5">
				<PlayerName
					birthday={user.birthday}
					className="truncate font-semibold text-base"
					flair={user.flair}
					nameColor={user.nameColor}
					steamId={user.steamId}
					tags={user.tags}
					title={user.title}
				>
					{user.name}
				</PlayerName>
				{user.badge ? <RoleMark kind={roleMarkOf(user.badge.kind)} /> : null}
				<ContributorBadge contributor={contributor} />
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
		<div aria-busy="true" aria-label="Loading profile" role="status">
			<Skeleton className="size-14 rounded-full" />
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

export function ProfileHoverBody({ steamId }: { steamId: string }) {
	const query = useProfileView(steamId);
	const href = `/u/${steamId}` as Route;
	if (query.isError) {
		return (
			<p className="text-muted-foreground text-sm">
				This profile could not be loaded.
			</p>
		);
	}
	if (!query.data) {
		return <Loading />;
	}
	const { data } = query;
	const { user } = data;
	const view = data.viewable === false ? null : (data as ProfileView);
	const status = view
		? view.statusText.trim() || plainBio(view.bio.markdown)
		: "";
	const presence = view ? presenceText(view.presence) : null;
	const adminBadge = adminBadgeOf(data);
	const contributorLevel = contributorLevelOf(view);
	const donorLevel = donorLevelOf(view);
	const roleLevels = roleLevelsOf(view);
	return (
		<div className="text-sm">
			<div className="flex items-start justify-between gap-3">
				<Link aria-label={user.name} href={href} prefetch={false}>
					<PlayerPicture
						className="size-14"
						player={{
							avatar: user.avatar,
							flair: user.flair,
							name: user.name,
							steamId,
						}}
					/>
				</Link>
				<FollowButton steamId={steamId} />
			</div>
			<div className="mt-2.5">
				<Identity contributor={view?.contributor} user={user} />
			</div>
			{presence ? (
				<p className="mt-1 text-emerald-600 text-xs dark:text-emerald-400">
					{presence}
				</p>
			) : null}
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
		</div>
	);
}
