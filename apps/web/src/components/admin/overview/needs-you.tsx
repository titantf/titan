"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { useStaffQueues } from "@/components/admin/admin-sidebar";
import { WORKSHOP_REVIEWS_NAV_ITEM } from "@/components/admin/workshop-reviews/workshop-reviews-nav";
import { Num } from "@/components/core/num";
import { WAITING_VOTES_HREF } from "@/components/servers/admin/balance/balance-links";
import { WORKSHOP_REVIEW_PAGES } from "@/config/admin-tab-pages";

import { QueueList, QueueListSkeleton } from "./overview-skeleton";

interface Tile {
	href: Route;
	key: string;
	label: string;
	/** null or undefined: not set up here, no tile. */
	n: number | null | undefined;
}

/**
 * "Needs you": one tile per queue that waits on staff, each opening its
 * queue. Tiles with work come first, tinted red; an empty one is plain.
 * Sideways scroll on a phone (two and a half tiles in view).
 * Wider screens wrap them, so every name can be read in full. The tiles are
 * blank until every count is known: a named one would jump to its new place.
 */
export function NeedsYou({
	banAppeals,
	followUps,
	reports,
	toReview,
}: {
	banAppeals: number;
	followUps: number;
	reports: number;
	/** Root only: follow ups sent in for review. */
	toReview: number | null;
}) {
	const { data, isError } = useStaffQueues();
	const isCounting = !(data || isError);
	const tiles: Tile[] = [
		{
			href: "/admin/reports" as Route,
			key: "reports",
			label: "Reports",
			n: reports,
		},
		{
			href: "/admin/ban-appeals" as Route,
			key: "appeals",
			label: "Ban appeals",
			n: banAppeals,
		},
		{
			href: "/admin/trade-bans" as Route,
			key: "trade-ban-appeals",
			label: "Trade ban appeals",
			n: data?.tradeBanAppeals,
		},
		{
			href: "/admin/support/tickets",
			key: "tickets",
			label: "Tickets",
			n: data?.tickets,
		},
		{
			href: "/admin/ban-reviews",
			key: "ban-reviews",
			label: "Ban votes",
			n: data?.banReviews,
		},
		{
			href: WORKSHOP_REVIEWS_NAV_ITEM.href,
			key: "workshop-reviews",
			label: "Workshop votes",
			n: data?.workshopReviews,
		},
		{
			href: WORKSHOP_REVIEW_PAGES.votes.path as Route,
			key: "community-votes",
			label: "Community votes",
			n: data?.communityVotes,
		},
		{
			href: "/admin/mission-submissions" as Route,
			key: "mission-reviews",
			label: "Mission reviews",
			n: data?.missionSubmissions,
		},
		{
			href: WAITING_VOTES_HREF,
			key: "weapon-votes",
			label: "Weapon votes",
			n: data?.balanceSuggestions,
		},
		{
			href: "/emotes",
			key: "emotes",
			label: "Emotes",
			n: data?.emotes,
		},
		{
			href: "/admin#activity" as Route,
			key: "follow-ups",
			label: "Your follow ups",
			n: followUps,
		},
	];
	if (toReview !== null) {
		tiles.push({
			href: "/admin#activity" as Route,
			key: "to-review",
			label: "To review",
			n: toReview,
		});
	}
	// Work first: on a phone the last tiles are off screen. The sort is stable.
	const ordered = tiles.toSorted(
		(a, b) => Number(hasWork(b)) - Number(hasWork(a))
	);
	return (
		<section aria-labelledby="needs-you" className="space-y-2">
			<h2
				className="font-medium text-muted-foreground text-xs uppercase tracking-wide"
				id="needs-you"
			>
				Needs you
			</h2>
			{isCounting ? (
				<div aria-busy>
					<span className="sr-only">Loading what waits on you</span>
					<QueueListSkeleton count={tiles.length} />
				</div>
			) : (
				<QueueList>
					{ordered.map((tile) =>
						typeof tile.n === "number" ? (
							<li
								className="w-[38%] shrink-0 snap-start md:w-auto"
								key={tile.key}
							>
								<QueueTile tile={tile} />
							</li>
						) : null
					)}
				</QueueList>
			)}
		</section>
	);
}

const hasWork = (tile: Tile) => (tile.n ?? 0) > 0;

function QueueTile({ tile }: { tile: Tile }) {
	const busy = hasWork(tile);
	return (
		<Link
			className={cn(
				"flex h-full min-h-[88px] flex-col justify-between gap-2 rounded-xl p-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:p-4",
				busy
					? "bg-chart-2/15 hover:bg-chart-2/25"
					: "bg-card hover:bg-tint-strong"
			)}
			href={tile.href}
		>
			<span className="font-medium text-sm">{tile.label}</span>
			<span
				className={cn(
					"font-display font-extrabold text-3xl tabular-nums leading-none",
					busy ? "text-chart-2" : "text-muted-foreground"
				)}
			>
				<Num value={tile.n ?? 0} />
			</span>
		</Link>
	);
}
