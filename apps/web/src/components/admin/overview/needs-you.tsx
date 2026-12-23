"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { useStaffQueues } from "@/components/admin/admin-sidebar";
import { Num } from "@/components/core/num";

interface Tile {
	href: Route;
	key: string;
	label: string;
	/** undefined while loading; null: not set up here, no tile. */
	n: number | null | undefined;
}

/**
 * "Needs you": one tile per queue that waits on staff, each opening its
 * queue. Tiles with work come first, tinted red; an empty one is plain.
 * Sideways scroll on a phone (two and a half tiles in view).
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
	const queue = (n: number | null | undefined) => (isError ? null : n);
	const tiles: Tile[] = [
		{
			href: "/admin/support/tickets?group=reports" as Route,
			key: "reports",
			label: "Reports",
			n: reports,
		},
		{
			href: "/admin/support/tickets?group=bans" as Route,
			key: "appeals",
			label: "Ban appeals",
			n: banAppeals,
		},
		{
			href: "/admin/support/tickets",
			key: "tickets",
			label: "Tickets",
			n: queue(data?.tickets),
		},
		{
			href: "/admin/ban-reviews",
			key: "ban-reviews",
			label: "Ban reviews",
			n: queue(data?.banReviews),
		},
		{
			href: "/admin/mission-submissions" as Route,
			key: "mission-reviews",
			label: "Mission reviews",
			n: queue(data?.missionSubmissions),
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
			<ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
				{ordered.map((tile) =>
					tile.n === null ? null : (
						<li
							className="w-[38%] shrink-0 snap-start md:w-auto"
							key={tile.key}
						>
							<QueueTile tile={tile} />
						</li>
					)
				)}
			</ul>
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
			<span className="truncate font-medium text-sm">{tile.label}</span>
			{tile.n === undefined ? (
				<span>
					<Skeleton className="h-8 w-10" />
					<span className="sr-only">Loading</span>
				</span>
			) : (
				<span
					className={cn(
						"font-display font-extrabold text-3xl tabular-nums leading-none",
						busy ? "text-chart-2" : "text-muted-foreground"
					)}
				>
					<Num value={tile.n ?? 0} />
				</span>
			)}
		</Link>
	);
}
