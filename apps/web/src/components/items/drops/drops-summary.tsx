"use client";

import type { DropRow, DropsSummary } from "@hype/contracts/item-history";
import { shownCopyName } from "@hype/contracts/shiny";
import { cn } from "@hype/ui/lib/utils";
import { ServerIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { ResetClock } from "@/components/core/reset-clock";
import { QualityDot } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import { QualityChip, qualityVar } from "../quality-chip";
import { DropStory, SerialLink } from "./drop-row";

const PANEL = "rounded-3xl bg-card p-4 sm:p-6";
const EYEBROW =
	"font-semibold text-muted-foreground text-xs uppercase tracking-wide";

/** Items found today per quality: one bar in the quality colours, then the numbers. */
function QualityBreakdown({ rows }: { rows: DropsSummary["byQuality"] }) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<div className="space-y-2">
			<div
				aria-hidden="true"
				className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
			>
				{rows.map((row) => (
					<span
						className="min-w-1.5"
						key={row.quality}
						style={{
							backgroundColor: qualityColor(row.quality),
							flexGrow: row.count,
						}}
					/>
				))}
			</div>
			<ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
				{rows.map((row) => (
					<li className="inline-flex items-center gap-1.5" key={row.quality}>
						<QualityDot quality={row.quality} />
						<span className="font-semibold tabular-nums">
							<Num value={row.count} />
						</span>
						<span className="text-muted-foreground">{row.quality}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

function Servers({ servers }: { servers: DropsSummary["servers"] }) {
	if (servers.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1.5">
			<h2 className={EYEBROW}>Luckiest servers, last 24 hours</h2>
			<ol className="space-y-1">
				{servers.map((server) => (
					<li
						className="flex items-center gap-2 rounded-xl bg-tint px-2.5 py-1.5 text-sm"
						key={server.id}
					>
						<ServerIcon
							aria-hidden="true"
							className="size-3.5 shrink-0 text-muted-foreground"
						/>
						{/* The count has its own line: beside it, the names of two servers
						    were cut to the same few letters (#1759). */}
						<div className="min-w-0 flex-1">
							<p className="break-words font-medium">
								{server.name || "Unnamed server"}
							</p>
							<p className="text-muted-foreground text-xs tabular-nums">
								<Num value={server.notable} /> notable of{" "}
								{countLabel(server.total, "item")}
							</p>
						</div>
					</li>
				))}
			</ol>
		</div>
	);
}

/** One of the rarest rows of the last 24 hours, large, on its quality colour. */
function BestCard({ row, lead }: { row: DropRow; lead: boolean }) {
	const { item } = row;
	return (
		<li
			className={cn(
				"relative flex items-center gap-3 overflow-hidden rounded-3xl bg-card p-3 sm:gap-4 sm:p-4",
				// The rarest one takes the full width; the others stand side by side.
				lead ? "sm:col-span-3" : "sm:flex-col sm:items-start"
			)}
			style={qualityVar(item.quality)}
		>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_150%_at_0%_50%,color-mix(in_srgb,var(--q)_34%,transparent),transparent_70%)]"
			/>
			<div className={cn("relative size-20 shrink-0", lead && "sm:size-32")}>
				<ItemTile item={item} priority={lead} size="fill" sizes="128px" />
			</div>
			{/* Full width in the column too: else a player's name, which has no
			    break in it, pushes the text out of the card (#1759). */}
			<div
				className={cn(
					"wrap-anywhere relative min-w-0 flex-1 space-y-1",
					!lead && "sm:w-full"
				)}
			>
				<QualityChip quality={item.quality} />
				<p
					className={cn(
						"text-balance font-display font-extrabold text-xl uppercase leading-none",
						lead && "sm:text-3xl"
					)}
				>
					<ColouredText text={shownCopyName(item)} />
				</p>
				{/* A player with many badges: they go to a line of their own when the
				    card is narrow, and the name stays whole beside the picture. */}
				<p className="text-muted-foreground text-sm leading-relaxed [&_.truncate]:max-w-[calc(100%-1.625rem)] [&_.truncate]:whitespace-normal [&_a>:last-child]:shrink [&_a>:last-child]:flex-wrap [&_a]:flex-wrap [&_a]:gap-y-0">
					<DropStory row={row} />
				</p>
				<p className="flex flex-wrap items-baseline gap-x-2 text-xs">
					<SerialLink className="text-sm" serial={row.serial} />
					<RelativeTime
						className="text-muted-foreground"
						date={row.at}
						withTitle
					/>
				</p>
			</div>
		</li>
	);
}

/**
 * The top of the drops page: how many items were found today (a UTC day),
 * of which quality, on which servers, and the rarest of the last 24 hours.
 */
export function DropsSummaryPanel({ summary }: { summary: DropsSummary }) {
	const [lead] = summary.best;
	return (
		<div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
			<section aria-label="Today" className={cn(PANEL, "space-y-4")}>
				<div>
					<p className={EYEBROW}>Today, UTC</p>
					<p className="font-display font-extrabold text-6xl tabular-nums leading-none">
						<Num value={summary.today} />
					</p>
					<p className="pt-1 text-muted-foreground text-sm">
						{summary.today === 1 ? "item" : "items"} found since <ResetClock />
					</p>
				</div>
				<QualityBreakdown rows={summary.byQuality} />
				<Servers servers={summary.servers} />
			</section>
			<section aria-labelledby="drops-best-title" className="space-y-2">
				<h2 className={EYEBROW} id="drops-best-title">
					Best of the last 24 hours
				</h2>
				{lead ? (
					<ul className="grid gap-2 sm:grid-cols-3">
						{summary.best.map((row) => (
							<BestCard key={row.id} lead={row.id === lead.id} row={row} />
						))}
					</ul>
				) : (
					<p className={cn(PANEL, "text-muted-foreground text-sm")}>
						Nothing notable in the last 24 hours. {summary.notableMinQuality}{" "}
						and better items, and everything that comes out of a chest, show up
						here.
					</p>
				)}
			</section>
		</div>
	);
}
