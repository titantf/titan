import type { MapSummary } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { creatorsLine, formatHours, playersNowLabel } from "../shared/format";
import { MapCover } from "../shared/map-cover";
import { RatingLine } from "../shared/stars";

export const mapHref = (name: string) =>
	`/maps/${encodeURIComponent(name)}` as Route;

/** "12" with a live dot, on the picture; reads "12 players playing now". */
export function PlayersNowChip({
	players,
	className,
}: {
	players: number;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"bg-background/90 text-foreground inline-flex h-5 items-center gap-1.5 rounded-md px-1.5 text-[11px] leading-none font-semibold tabular-nums shadow-sm",
				className
			)}
			title={playersNowLabel(players)}
		>
			<span
				aria-hidden="true"
				className="bg-success size-1.5 shrink-0 rounded-full"
			/>
			<span aria-hidden="true">{formatNumber(players)}</span>
			<span className="sr-only">{playersNowLabel(players)}</span>
		</span>
	);
}

/**
 * One map on the wall: the cover picture is most of the card, then the
 * title in the display face, rating, hours played in the last 30 days and
 * the creators. The title link stretches over the whole card.
 */
export function MapCard({
	map,
	eager = false,
}: {
	map: MapSummary;
	eager?: boolean;
}) {
	const creators = creatorsLine(map.creators.map((c) => c.name));
	const hours = formatHours(map.last30.secondsPlayed);
	return (
		<article className="group bg-card hover:bg-tint-strong has-[a:focus-visible]:ring-ring relative flex flex-col overflow-hidden rounded-xl transition-colors has-[a:focus-visible]:ring-2">
			<MapCover
				className="aspect-[16/10]"
				eager={eager}
				mode={map.mode}
				shot={map.cover}
				title={map.title}
			>
				{map.playersNow > 0 ? (
					<PlayersNowChip
						className="absolute top-2 right-2"
						players={map.playersNow}
					/>
				) : null}
			</MapCover>
			<div className="flex flex-1 flex-col gap-1.5 p-3">
				<div className="min-w-0">
					<h3 className="font-display truncate text-[15px] leading-tight font-extrabold uppercase sm:text-lg">
						<Link
							className="outline-none after:absolute after:inset-0 focus-visible:underline"
							href={mapHref(map.name)}
						>
							{map.title}
						</Link>
					</h3>
					{map.title.toLowerCase() === map.name.toLowerCase() ? null : (
						<p className="text-muted-foreground truncate text-xs">{map.name}</p>
					)}
				</div>
				<RatingLine rating={map.rating} />
				<p
					className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs"
					title={`${formatHours(map.last30.secondsPlayed, { long: true })} played in the last 30 days`}
				>
					<ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
					<span className="text-foreground font-medium tabular-nums">
						{hours}
					</span>
					<span className="truncate">in 30 days</span>
				</p>
				{creators ? (
					<p className="text-muted-foreground mt-auto truncate pt-0.5 text-xs">
						{creators}
					</p>
				) : null}
			</div>
		</article>
	);
}
