"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { MapRating } from "@hype/contracts/maps";
import { StarIcon } from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { countLabel, formatNumber } from "@/lib/format";

import { Panel } from "./admin-bits";
import { ratingAverageText, ratingRows } from "./map-admin-status";
import type { MapAdminActions } from "./use-map-admin";

/** The players' rating of the map; root can wipe it (e.g. after brigading). */
export function MapRatingPanel({
	mapName,
	rating,
	reset,
	role,
}: {
	mapName: string;
	rating: MapRating;
	reset: MapAdminActions["resetRatings"];
	role: string;
}) {
	const rows = ratingRows(rating);
	const rated = rating.count > 0;
	return (
		<Panel id="map-db-rating" title="Rating">
			{rated ? (
				<div className="flex items-end gap-3">
					<p className="font-display text-4xl leading-none font-extrabold uppercase tabular-nums">
						{ratingAverageText(rating)}
					</p>
					<p className="text-muted-foreground pb-0.5 text-sm">
						from {countLabel(rating.count, "player")}
					</p>
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					{ratingAverageText(rating)}
				</p>
			)}
			<ul aria-label="Ratings by stars" className="space-y-1.5">
				{rows.map((r) => (
					<li
						className="grid grid-cols-[2.5rem_1fr_3.5rem] items-center gap-2 text-sm"
						key={r.stars}
					>
						<span className="flex items-center gap-1 tabular-nums">
							{r.stars}
							<StarIcon
								aria-hidden
								className="text-muted-foreground size-3 fill-current"
							/>
							<span className="sr-only">
								{r.stars === 1 ? "star" : "stars"}
							</span>
						</span>
						<span
							aria-hidden
							className="bg-tint-strong h-2 overflow-hidden rounded-full"
						>
							<span
								className="bg-brand block h-full rounded-full"
								style={{ width: `${r.share}%` }}
							/>
						</span>
						<span className="text-muted-foreground text-right tabular-nums">
							{formatNumber(r.count)}
						</span>
					</li>
				))}
			</ul>
			{hasRole(role, "root") ? (
				<ConfirmButton
					confirmLabel="Reset ratings"
					description={`Deletes ${countLabel(rating.count, "rating")} of ${mapName}. Those players can rate it again. This cannot be undone.`}
					destructive
					disabled={!rated || reset.isPending}
					onConfirm={() => reset.mutate()}
					title={`Reset the rating of ${mapName}?`}
					variant="ghost"
				>
					Reset ratings
				</ConfirmButton>
			) : null}
		</Panel>
	);
}
