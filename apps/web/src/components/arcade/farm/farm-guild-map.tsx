"use client";

/**
 * Every plot of guild land, row by row: the guild on it, what it grows and
 * how today's robot raid on the row goes. A free plot can be bought by the
 * owner or an officer of a guild without land.
 */
import type {
	GuildLandOwner,
	GuildLandPlot,
} from "@hype/contracts/farm-guild-land";
import { GUILD_LAND } from "@hype/contracts/farm-guild-land-rules";
import type { RaidRow } from "@hype/contracts/farm-raid";
import { RAID_ROWS, raidRowOf } from "@hype/contracts/farm-raid-rules";
import Link from "next/link";

import { ConfirmButton } from "@/components/core/confirm-button";
import { formatCredits } from "@/lib/format";

import { GuildGround } from "./farm-guild-ground";
import { raidLine } from "./farm-guild-raids";

/** What a plot needs to be bought from its place on the map. */
export interface PlotSale {
	/** False while the player's credits do not reach. */
	affordable: boolean;
	guild: GuildLandOwner;
	onBuy: (number: number) => void;
	/** The plot whose purchase is on its way. */
	pending: number | null;
}

/** The rows of neighbours, counted from 1. */
const ROWS = Array.from({ length: RAID_ROWS }, (_, i) => i + 1);

const price = formatCredits(GUILD_LAND.priceCents, { unit: true });
const week = formatCredits(GUILD_LAND.upkeepCents, { unit: true });

function cropLine({ crop }: GuildLandPlot): string {
	if (!crop) {
		return "Nothing planted";
	}
	return crop.ripe
		? `${crop.name}, ripe`
		: `${crop.name}, ${Math.floor((crop.water / crop.need) * 100)}%`;
}

function Plot({ plot, sale }: { plot: GuildLandPlot; sale: PlotSale | null }) {
	const { guild, number } = plot;
	return (
		<li className="space-y-2">
			<GuildGround className="gl-tile" plot={plot} size="tile" />
			{guild ? (
				<div className="min-w-0">
					<Link
						className="block truncate font-semibold text-sm underline-offset-4 hover:underline"
						href={`/guilds/${encodeURIComponent(guild.tag)}`}
						prefetch={false}
						title={guild.name}
					>
						{guild.name}
					</Link>
					<p className="text-muted-foreground text-xs tabular-nums">
						Plot {number}. {cropLine(plot)}
					</p>
				</div>
			) : (
				<div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
					<div className="min-w-0">
						<p className="font-semibold text-sm">Plot {number}</p>
						<p className="text-muted-foreground text-xs">Free</p>
					</div>
					{sale ? (
						<ConfirmButton
							busy={sale.pending === number}
							className="max-md:min-h-11"
							confirmLabel="Buy"
							description={`This costs ${price} from your own balance and includes the first week. After that the land needs ${week} a week, or it goes back on sale.`}
							disabled={!sale.affordable || sale.pending !== null}
							label={`Buy plot ${number}`}
							onConfirm={() => sale.onBuy(number)}
							title={`Buy plot ${number} for ${sale.guild.name}?`}
						>
							Buy
						</ConfirmButton>
					) : null}
				</div>
			)}
		</li>
	);
}

export function GuildLandPlots({
	plots,
	raids,
	sale,
}: {
	plots: readonly GuildLandPlot[];
	raids: readonly RaidRow[];
	/** Null for everyone who cannot buy land now. */
	sale: PlotSale | null;
}) {
	return (
		<section aria-labelledby="guild-plots-title" className="space-y-3">
			<div className="space-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="guild-plots-title"
				>
					All plots
				</h2>
				<p className="text-muted-foreground text-sm">
					A plot costs {price} and stays with the guild for {week} a week. A
					guild owns one plot. Guilds on the same row defend it together.
				</p>
			</div>
			<div className="space-y-6">
				{ROWS.map((row) => {
					const raid = raids.find((r) => r.row === row);
					return (
						<div className="space-y-2" key={row}>
							<div className="flex flex-wrap items-baseline gap-x-3">
								<h3 className="font-semibold">Row {row}</h3>
								{raid ? (
									<p className="text-muted-foreground text-sm tabular-nums">
										{raidLine(raid)}
									</p>
								) : null}
							</div>
							<ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 xl:grid-cols-6">
								{plots
									.filter((plot) => raidRowOf(plot.number) === row)
									.map((plot) => (
										<Plot key={plot.number} plot={plot} sale={sale} />
									))}
							</ul>
						</div>
					);
				})}
			</div>
		</section>
	);
}
