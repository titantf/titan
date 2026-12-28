"use client";

// What a player has of the MvM Book (#4074): missions finished, 5 stars, star
// chests and map chests.
import type { MissionBookTotals } from "@hype/contracts/mission-book";
import type { MissionListOwn } from "@hype/contracts/mission-list";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";

import { completionPercent } from "@/components/inventory/constants";
import { countLabel } from "@/lib/format";

import { BookBar } from "./book-bar";

const PARTS: readonly { id: keyof MissionBookTotals; label: string }[] = [
	{ id: "missions", label: "Missions finished" },
	{ id: "fiveStars", label: "Missions with 5 stars" },
	{ id: "starChests", label: "Star chests" },
	{ id: "mapChests", label: "Map chests" },
];

/** How full the whole book is, all four parts together. */
export function bookPercent(totals: MissionBookTotals): number | null {
	const parts = PARTS.map(({ id }) => totals[id]);
	return completionPercent(
		parts.reduce((sum, { done }) => sum + done, 0),
		parts.reduce((sum, { of }) => sum + of, 0)
	);
}

/** Why the missions of old maps are not in the numbers. */
const extraLine = (count: number): string =>
	count === 1
		? "1 more finished mission does not count: no server plays it, or it pays no chests."
		: `${countLabel(count, "more finished mission")} do not count: no server plays them, or they pay no chests.`;

/** What a player with nothing finished does first. */
function FirstMission() {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-3">
			<p className="text-sm">
				You have no finished mission yet. Finish one on our servers and it shows
				here.
			</p>
			<Button
				nativeButton={false}
				render={<Link href="/servers" />}
				size="sm"
				variant="secondary"
			>
				Find a server
			</Button>
		</div>
	);
}

export function BookTotals({
	own: { extraFinished, owner, totals },
}: {
	own: MissionListOwn;
}) {
	const empty = totals.missions.done + extraFinished === 0;
	return (
		<div className="@container space-y-3">
			<div className="grid gap-2 @md:grid-cols-2 @5xl:grid-cols-4">
				{PARTS.map(({ id, label }) => (
					<BookBar
						className="rounded-lg bg-tint p-3"
						count={totals[id]}
						key={id}
						label={label}
					/>
				))}
			</div>
			<p className="max-w-prose text-muted-foreground text-xs">
				Stars and chests come from ranked runs. An older or unranked run only
				shows that the mission was finished.
				{extraFinished > 0 ? ` ${extraLine(extraFinished)}` : ""}
			</p>
			{empty && owner.isOwner ? <FirstMission /> : null}
		</div>
	);
}
