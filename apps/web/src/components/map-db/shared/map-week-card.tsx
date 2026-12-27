// The map of the week (titantf/titan#377): the map list's own picture, chips
// and rating, with the time until the next one. On the maps page and on the
// front page for visitors.
import type { MapWeek } from "@hype/contracts/map-week";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { Countdown } from "@/components/casino/countdown";

import { InRotationChip, mapHref, PlayersNowChip } from "../list/map-card";
import { MapCover } from "./map-cover";
import { MapFileName } from "./map-file-name";
import { RatingLine } from "./stars";

/** Draws nothing while the week has no map. */
export function MapWeekCard({
	className,
	week,
}: {
	className?: string;
	week: MapWeek | null;
}) {
	const map = week?.map;
	if (!(week && map)) {
		return null;
	}
	return (
		<article
			className={cn(
				"group relative flex flex-col overflow-hidden rounded-xl bg-card text-card-foreground transition-colors hover:bg-tint-strong has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring sm:flex-row",
				className
			)}
		>
			<MapCover
				className="aspect-[16/9] sm:w-72 sm:shrink-0"
				eager
				mode={map.mode}
				shot={map.cover}
				title={map.title}
			>
				{map.rotationServers > 0 ? (
					<InRotationChip
						className="absolute bottom-2 left-2"
						servers={map.rotationServers}
					/>
				) : null}
				{map.playersNow > 0 ? (
					<PlayersNowChip
						className="absolute top-2 right-2"
						players={map.playersNow}
					/>
				) : null}
			</MapCover>
			<div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 p-4 sm:px-6">
				<p className="font-semibold text-brand-text text-sm">Map of the week</p>
				<h2 className="break-words font-display font-extrabold text-2xl uppercase leading-none sm:text-3xl">
					<Link
						className="outline-none after:absolute after:inset-0 focus-visible:underline"
						href={mapHref(map.name)}
					>
						{map.title}
					</Link>
				</h2>
				{map.title.toLowerCase() === map.name.toLowerCase() ? null : (
					<p className="text-muted-foreground text-xs">
						<MapFileName name={map.name} />
					</p>
				)}
				<RatingLine rating={map.rating} />
				<p className="text-muted-foreground text-sm">
					Next map in <Countdown endedLabel="a moment" to={week.endsAt} />
				</p>
			</div>
		</article>
	);
}
