"use client";

// What the profile hover card shows (profile-hover.tsx): who the player is,
// their levels, a few stats and the follow / view actions. Every field comes
// from the profile API and is left out when the player has none.
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { Num } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevels } from "@/components/progression/player-levels";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { formatNumber } from "@/lib/format";
import { FollowButton } from "./follow-button";
import { useFollowCounts } from "./follow-queries";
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

function Identity({ user }: { user: AuthorSummary }) {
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
				>
					{user.name}
				</PlayerName>
				{user.badge ? (
					<span className="shrink-0 rounded-full bg-muted px-1.5 py-px font-medium text-[10px] text-muted-foreground">
						{user.badge.label}
					</span>
				) : null}
			</p>
			{user.username ? (
				<p className="truncate text-muted-foreground text-xs">
					@{user.username}
				</p>
			) : null}
		</div>
	);
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
	return (
		// Label first for screen readers, value on top on screen.
		<div className="flex min-w-0 flex-col-reverse rounded-xl bg-muted px-2 py-1.5">
			<dt className="truncate text-[11px] text-muted-foreground">{label}</dt>
			<dd className="truncate font-semibold text-sm tabular-nums">{value}</dd>
		</div>
	);
}

function Stats({ view }: { view: ProfileView }) {
	const stats: { label: string; value: ReactNode }[] = [];
	if (view.ranking.overall.rank > 0) {
		stats.push({
			label: "Rank",
			value: `#${formatNumber(view.ranking.overall.rank)}`,
		});
	}
	stats.push({ label: "Kills", value: <Num value={view.stats.kills} /> });
	if (view.stats.hoursPlayed === null) {
		stats.push({ label: "K/D", value: view.stats.kdr.toFixed(2) });
	} else {
		stats.push({
			label: "Hours",
			value: <Num value={Math.round(view.stats.hoursPlayed)} />,
		});
	}
	return (
		<dl className="mt-3 grid grid-cols-3 gap-1.5">
			{stats.map((s) => (
				<Stat key={s.label} label={s.label} value={s.value} />
			))}
		</dl>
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
	return (
		<div className="text-sm">
			<div className="flex items-start justify-between gap-3">
				<Link aria-label={user.name} href={href} prefetch={false}>
					<Avatar className="size-14">
						<AvatarImage alt="" src={smallAvatar(user.avatar)} />
						<ClassAvatarFallback seed={user.name} />
					</Avatar>
				</Link>
				<FollowButton steamId={steamId} />
			</div>
			<div className="mt-2.5">
				<Identity user={user} />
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
			<PlayerLevels
				career={user.level}
				className="mt-3"
				steamId={view ? steamId : null}
			/>
			{view ? <Stats view={view} /> : null}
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
