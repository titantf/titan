import type { MapSummary } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Num } from "@/components/core/num";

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
				"inline-flex h-5 items-center gap-1.5 rounded-md bg-background/90 px-1.5 font-semibold text-[11px] text-foreground tabular-nums leading-none shadow-sm",
				className
			)}
			title={playersNowLabel(players)}
		>
			<span
				aria-hidden="true"
				className="size-1.5 shrink-0 rounded-full bg-success"
			/>
			<span aria-hidden="true">
				<Num value={players} />
			</span>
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
		<article className="group relative flex flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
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
					<h3 className="truncate font-display font-extrabold text-[15px] uppercase leading-tight sm:text-lg">
						<Link
							className="outline-none after:absolute after:inset-0 focus-visible:underline"
							href={mapHref(map.name)}
						>
							{map.title}
						</Link>
					</h3>
					{map.title.toLowerCase() === map.name.toLowerCase() ? null : (
						<p className="truncate text-muted-foreground text-xs">{map.name}</p>
					)}
				</div>
				<RatingLine rating={map.rating} />
				<p
					className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs"
					title={`${formatHours(map.last30.secondsPlayed, { long: true })} played in the last 30 days`}
				>
					<ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
					<span className="font-medium text-foreground tabular-nums">
						{hours}
					</span>
					<span className="truncate">in 30 days</span>
				</p>
				{creators ? (
					<p className="mt-auto truncate pt-0.5 text-muted-foreground text-xs">
						{creators}
					</p>
				) : null}
			</div>
		</article>
	);
}
