import type { RegionStandingRow } from "@hype/contracts/stats-regions";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { boardHref } from "./board-scope";
import { PlayerCell } from "./player-cell";

/**
 * Regions against each other: one card per region with players, most total
 * XP first. The bar is the region's XP as a share of the leading region's.
 * Each card opens that region's player board. A row that scrolls sideways on
 * a phone, a grid from `sm` up.
 */
export function RegionStandingsStrip({
	regions,
}: {
	regions: RegionStandingRow[];
}) {
	const ranked = regions.filter((region) => region.players > 0);
	const lead = Math.max(1, ...ranked.map((region) => region.score));
	return (
		<section aria-labelledby="region-standings" className="mb-6">
			<h2
				className="font-display mb-2 text-xl font-extrabold uppercase"
				id="region-standings"
			>
				Regions
			</h2>
			{ranked.length === 0 ? (
				<p className="bg-tint text-muted-foreground rounded-lg px-4 py-6 text-center text-sm">
					No region has players yet. A player joins a region through the country
					on their profile.
				</p>
			) : (
				<ol className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
					{ranked.map((region) => (
						<li
							className={cn(
								"relative w-64 shrink-0 rounded-lg p-3 sm:w-auto",
								region.rank === 1 ? "bg-brand/15" : "bg-card"
							)}
							key={region.id}
						>
							<div className="flex items-center justify-between gap-2">
								<Link
									className="focus-visible:after:ring-ring min-w-0 truncate font-semibold outline-none after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:after:ring-2"
									href={
										boardHref("/leaderboards", { region: region.id }) as Route
									}
								>
									{region.name}
								</Link>
								<span className="font-display text-muted-foreground shrink-0 font-extrabold tabular-nums">
									<span className="sr-only">Rank </span>#{region.rank}
								</span>
							</div>
							<p className="font-display mt-1.5 text-2xl leading-none font-extrabold tabular-nums">
								{formatNumber(region.score)}{" "}
								<span className="text-muted-foreground font-sans text-xs font-medium">
									XP
								</span>
							</p>
							<div
								aria-hidden
								className="bg-tint-strong mt-2 h-1.5 overflow-hidden rounded-full"
							>
								<div
									className="bg-brand h-full rounded-full"
									style={{
										width: `${Math.max(2, Math.round((region.score / lead) * 100))}%`,
									}}
								/>
							</div>
							<dl className="mt-2 grid grid-cols-2 gap-x-3 text-[13px] tabular-nums">
								<div>
									<dt className="text-muted-foreground text-xs">Players</dt>
									<dd className="font-medium">
										{formatNumber(region.players)}
									</dd>
								</div>
								<div>
									<dt className="text-muted-foreground text-xs">Average XP</dt>
									<dd className="font-medium">
										{formatNumber(region.averageScore)}
									</dd>
								</div>
							</dl>
							{region.topPlayer ? (
								<div className="relative z-10 mt-2 flex min-w-0 items-center gap-2 text-[13px]">
									<span className="text-muted-foreground shrink-0 text-xs">
										Top player
									</span>
									<PlayerCell player={region.topPlayer.player} />
								</div>
							) : null}
						</li>
					))}
				</ol>
			)}
		</section>
	);
}
