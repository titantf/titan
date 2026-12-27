import type { RegionStandingRow } from "@hype/contracts/stats-regions";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { CAREER_HREF } from "@/config/leaderboard-pages";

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
				className="mb-2 font-display font-extrabold text-xl uppercase"
				id="region-standings"
			>
				Regions
			</h2>
			{ranked.length === 0 ? (
				<p className="rounded-lg bg-tint px-4 py-6 text-center text-muted-foreground text-sm">
					No region has players yet. A player joins a region through the country
					on their profile.
				</p>
			) : (
				<ol className="page-bleed relative -mt-1 flex gap-2 overflow-x-auto py-1 sm:mx-0 sm:mt-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:py-0 lg:grid-cols-4">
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
									className="min-w-0 truncate font-semibold outline-none after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring"
									href={boardHref(CAREER_HREF, { region: region.id }) as Route}
								>
									{region.name}
								</Link>
								<span className="shrink-0 font-display font-extrabold text-muted-foreground tabular-nums">
									<span className="sr-only">Rank </span>#{region.rank}
								</span>
							</div>
							<p className="mt-1.5 font-display font-extrabold text-2xl tabular-nums leading-none">
								<CurrencyAmount amount={region.score} currency="xp" />
							</p>
							<div
								aria-hidden
								className="mt-2 h-1.5 overflow-hidden rounded-full bg-tint-strong"
							>
								<div
									className="h-full rounded-full bg-brand"
									style={{
										width: `${Math.max(2, Math.round((region.score / lead) * 100))}%`,
									}}
								/>
							</div>
							<dl className="mt-2 grid grid-cols-2 gap-x-3 text-[13px] tabular-nums">
								<div>
									<dt className="text-muted-foreground text-xs">Players</dt>
									<dd className="font-medium">
										<Num value={region.players} />
									</dd>
								</div>
								<div>
									<dt className="text-muted-foreground text-xs">Average XP</dt>
									<dd className="font-medium">
										<CurrencyAmount
											amount={region.averageScore}
											currency="xp"
										/>
									</dd>
								</div>
							</dl>
							{region.topPlayer ? (
								<div className="relative z-10 mt-2 flex min-w-0 items-center gap-2 text-[13px]">
									<span className="shrink-0 text-muted-foreground text-xs">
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
