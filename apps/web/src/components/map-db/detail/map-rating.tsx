import type { MapRating } from "@hype/contracts/maps";
import { MAP_RATING_MIN_MINUTES } from "@hype/contracts/maps";
import { StarIcon } from "lucide-react";

import { countLabel, percentShares } from "@/lib/format";

import { formatStars, ratingLabel } from "../shared/format";
import { Stars } from "../shared/stars";
import { Panel } from "./panel";

const FIVE_DOWN = [5, 4, 3, 2, 1] as const;

/**
 * The map's rating: the average, how many rated it and how the stars
 * spread. Players rate in game with !rate (the server checks their time on
 * the map).
 */
export function MapRatingPanel({ rating }: { rating: MapRating }) {
	const shares = percentShares(rating.distribution);
	return (
		<Panel id="map-rating" title="Rating">
			{rating.count > 0 ? (
				<div className="flex items-end gap-3">
					<span className="font-display font-extrabold text-5xl tabular-nums leading-none">
						{formatStars(rating.average)}
					</span>
					<div className="space-y-1 pb-0.5">
						<Stars
							label={ratingLabel(rating)}
							starClassName="size-4"
							value={rating.average}
						/>
						<p className="text-muted-foreground text-xs">
							{countLabel(rating.count, "rating")}
						</p>
					</div>
				</div>
			) : (
				<p className="font-display font-extrabold text-2xl text-muted-foreground uppercase">
					Not rated yet
				</p>
			)}
			{rating.count > 0 ? (
				<ul aria-label="Ratings by stars" className="mt-4 space-y-1.5">
					{FIVE_DOWN.map((stars) => (
						<li className="flex items-center gap-2 text-xs" key={stars}>
							<span
								aria-hidden="true"
								className="flex w-7 shrink-0 items-center gap-0.5 tabular-nums"
							>
								{stars}
								<StarIcon className="size-3 fill-current text-muted-foreground" />
							</span>
							<span className="sr-only">
								{countLabel(stars, "star")}:{" "}
								{countLabel(rating.distribution[stars - 1] ?? 0, "rating")},
							</span>
							<span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
								<span
									className="block h-full rounded-full bg-brand"
									style={{ width: `${shares[stars - 1] ?? 0}%` }}
								/>
							</span>
							<span className="w-10 shrink-0 text-right text-muted-foreground tabular-nums">
								{shares[stars - 1] ?? 0}%
							</span>
						</li>
					))}
				</ul>
			) : null}
			<p className="mt-4 rounded-lg bg-muted/60 p-3 text-muted-foreground text-sm">
				Rate this map in game with !rate after {MAP_RATING_MIN_MINUTES} minutes
				on it.
			</p>
		</Panel>
	);
}
