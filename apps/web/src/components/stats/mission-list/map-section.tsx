"use client";

// A map of the list of MvM missions (#4160): its picture, what the player has
// of it (#4074), its Legendary Chest and its missions.
import type {
	BookMapChest,
	MissionBookTotals,
} from "@hype/contracts/mission-book";
import type {
	MissionListItem,
	MissionListMap,
} from "@hype/contracts/mission-list";
import { MVM_RECORD_REWARDS } from "@hype/game-contract/domains/presentation-gamemodes/mvm-record-numbers";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import Link from "next/link";

import { MapPicture } from "@/components/servers/map-picture";
import type { ServerView } from "@/components/servers/types";
import { qualityTextColor } from "@/lib/name-color";

import { BookBar } from "../mission-book/book-bar";
import { MissionCard } from "../mission-book/book-mission";
import { mapChestLine } from "../mission-book/book-text";
import { missionMapHref } from "../mission-path";
import { ChestPicture } from "../mission-star-rewards";

const MAP_CHEST = MVM_RECORD_REWARDS.map.chest;

export const MISSION_GRID = "grid gap-2 sm:grid-cols-2 lg:grid-cols-3";

/** The chest for 5 stars on every mission of the map. */
function MapChest({ chest }: { chest: BookMapChest }) {
	return (
		<div className="flex items-center gap-2.5 max-sm:w-full">
			<span className={cn("shrink-0", chest.earned || "opacity-35 grayscale")}>
				<ChestPicture chest={MAP_CHEST} />
			</span>
			<p className="min-w-0 text-sm sm:max-w-44">
				<b className="block" style={{ color: qualityTextColor(MAP_CHEST) }}>
					{MAP_CHEST} Chest
				</b>
				<span className="flex items-center gap-1 text-muted-foreground text-xs">
					{chest.earned ? (
						<CheckIcon aria-hidden className="size-3.5 text-success" />
					) : null}
					{mapChestLine(chest)}
				</span>
			</p>
		</div>
	);
}

/** Its own progress; nothing for a map with no mission that counts. */
function MapProgress({
	totals: { fiveStars, missions, starChests },
}: {
	totals: MissionBookTotals;
}) {
	if (missions.of === 0) {
		return null;
	}
	return (
		<div className="max-w-md space-y-1">
			<BookBar count={missions} label="Finished" />
			<p className="text-muted-foreground text-xs tabular-nums">
				{fiveStars.done} / {fiveStars.of} with 5 stars, {starChests.done} /{" "}
				{starChests.of} star chests
			</p>
		</div>
	);
}

export function MapSection({
	hasPlayer,
	live,
	map: { chest, map, totals },
	missions,
	name,
}: {
	/** The list knows whose progress it shows. */
	hasPlayer: boolean;
	live: ReadonlyMap<string, ServerView>;
	map: MissionListMap;
	missions: readonly MissionListItem[];
	name: string;
}) {
	const single = missions.length === 1;
	return (
		<section
			aria-label={name}
			className={cn(
				"space-y-3 rounded-xl bg-tint p-3 sm:p-4",
				// One mission goes beside its map, not alone in a row of three.
				single && "md:grid md:grid-cols-2 md:items-center md:gap-4 md:space-y-0"
			)}
		>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<MapPicture
					className="aspect-[16/10] w-24 shrink-0 rounded-lg sm:w-40"
					map={map}
					mode="mvm"
					px={160}
				/>
				<div className="min-w-0 flex-1 space-y-1.5">
					<h2 className="break-words font-display font-extrabold text-lg uppercase leading-tight sm:text-xl">
						<Link
							className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							href={missionMapHref(map)}
							prefetch={false}
						>
							{name}
						</Link>
					</h2>
					{totals ? <MapProgress totals={totals} /> : null}
				</div>
				{chest ? <MapChest chest={chest} /> : null}
			</div>
			<ul className={single ? "grid" : MISSION_GRID}>
				{missions.map((mission) => (
					<li className="flex min-w-0" key={mission.id}>
						<MissionCard
							hasPlayer={hasPlayer}
							mission={mission}
							server={live.get(mission.id)}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
