import {
	MAP_RATING_MIN_MINUTES,
	type MapRating,
	type MapVersion,
} from "@hype/contracts/maps";
import { StarIcon } from "lucide-react";

import { countLabel, percentShares } from "@/lib/format";

import { formatStars, ratingLabel } from "../shared/format";
import { Stars } from "../shared/stars";
import { Panel } from "./panel";

const FIVE_DOWN = [5, 4, 3, 2, 1] as const;

type Rated = Pick<MapRating, "average" | "count">;

/** The ratings of all versions as one: what the list of maps shows. */
function ratedTogether(versions: readonly { rating: Rated }[]): Rated {
	let count = 0;
	let stars = 0;
	for (const { rating } of versions) {
		count += rating.count;
		stars += Math.round(rating.average * rating.count);
	}
	return { average: count > 0 ? stars / count : 0, count };
}

/**
 * The map's rating: the average, how many rated it and how the stars
 * spread. Players rate in game with !rate (the server checks their time on
 * the map). The list of maps has the ratings of every version, so with
 * ratings of other versions the panel says which are whose (#6432).
 */
export function MapRatingPanel({
	rating,
	versions,
}: {
	rating: MapRating;
	versions: readonly Pick<MapVersion, "rating">[];
}) {
	const shares = percentShares(rating.distribution);
	const all = ratedTogether(versions);
	const others = all.count > rating.count;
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
							size="lg"
							value={rating.average}
						/>
						<p className="text-muted-foreground text-xs">
							{countLabel(rating.count, "rating")}
							{others ? " of this version" : null}
						</p>
					</div>
				</div>
			) : (
				<p className="font-display font-extrabold text-2xl text-muted-foreground uppercase">
					{others ? "This version is not rated yet" : "Not rated yet"}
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
			{others ? (
				<p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
					<span className="font-medium">All versions</span>
					<Stars label={ratingLabel(all)} value={all.average} />
					<span className="text-muted-foreground tabular-nums">
						{formatStars(all.average)}, {countLabel(all.count, "rating")}
					</span>
				</p>
			) : null}
			<p className="mt-4 rounded-lg bg-muted/60 p-3 text-muted-foreground text-sm">
				Rate this map in game with !rate after {MAP_RATING_MIN_MINUTES} minutes
				on it. Tell staff more with !feedback.
			</p>
		</Panel>
	);
}
