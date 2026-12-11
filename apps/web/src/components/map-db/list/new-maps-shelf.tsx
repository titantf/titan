import type { MapSummary } from "@hype/contracts/maps";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { RelativeTime } from "@/components/site/relative-time";

import { MapCover } from "../shared/map-cover";
import { mapHref } from "./map-card";

/** A wide picture with the title on a dark scrim and when it was added. */
function ShelfTile({ map, eager }: { map: MapSummary; eager: boolean }) {
	return (
		<Link
			className="group block overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={mapHref(map.name)}
		>
			<MapCover
				className="aspect-video"
				eager={eager}
				fallbackTitle={false}
				mode={map.mode}
				shot={map.cover}
				title={map.title}
			>
				<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3 pt-12 text-white">
					<p className="truncate font-display font-extrabold text-xl uppercase leading-none">
						{map.title}
					</p>
					{map.addedAt ? (
						<RelativeTime
							className="mt-1.5 block text-white/80 text-xs"
							date={map.addedAt}
							prefix="Added"
						/>
					) : null}
				</div>
			</MapCover>
		</Link>
	);
}

/**
 * The newest maps as a row of wide pictures above the wall. Scrolls sideways
 * on every screen (snap to a tile); every tile is a link, so Tab walks it.
 */
export function NewMapsShelf({
	maps,
	allHref,
}: {
	maps: MapSummary[];
	/** The full list sorted by newest. */
	allHref: string;
}) {
	return (
		<section aria-labelledby="new-maps-title" className="space-y-3">
			<div className="flex items-baseline justify-between gap-3">
				<h2
					className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
					id="new-maps-title"
				>
					New maps
				</h2>
				<Link
					className="inline-flex items-center gap-1 font-medium text-brand-text text-sm hover:underline"
					href={allHref as Route}
				>
					All by newest
					<ArrowRightIcon aria-hidden="true" className="size-3.5" />
				</Link>
			</div>
			<ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:scroll-px-0 md:px-0">
				{maps.map((map, index) => (
					<li
						className="w-[80%] max-w-[360px] shrink-0 snap-start sm:w-[340px]"
						key={map.name}
					>
						<ShelfTile eager={index < 2} map={map} />
					</li>
				))}
			</ul>
		</section>
	);
}
