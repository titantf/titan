// Gold, silver and bronze for a vote's top three options (#398).
import { cn } from "@hype/ui/lib/utils";
import { TrophyIcon } from "lucide-react";

export type Place = 1 | 2 | 3;

/**
 * Places 1 to 3 by normal votes. Options with the same count share a place
 * and the next place is skipped (two golds, then bronze), so the same tally
 * always gives the same medals. Options with no votes get no medal.
 */
export function podiumPlaces(
	rows: readonly { id: string; value: number }[]
): Map<string, Place> {
	const places = new Map<string, Place>();
	for (const row of rows) {
		if (row.value <= 0) {
			continue;
		}
		const place = 1 + rows.filter((other) => other.value > row.value).length;
		if (place <= 3) {
			places.set(row.id, place as Place);
		}
	}
	return places;
}

/** A card spells out this many options; a vote with a few more shows them all. */
const OPTIONS_SHOWN = 6;
const OPTIONS_FIT = 8;

/**
 * The options a card names. A short list stays in its own order; of a long one
 * (a vote can have 60) the six with the most votes, best first.
 */
export function topOptions<T extends { percentage: number }>(
	options: readonly T[]
): { more: number; shown: T[] } {
	if (options.length <= OPTIONS_FIT) {
		return { more: 0, shown: [...options] };
	}
	const shown = [...options]
		.sort((a, b) => b.percentage - a.percentage)
		.slice(0, OPTIONS_SHOWN);
	return { more: options.length - shown.length, shown };
}

const METAL: Record<Place, { bar: string; icon: string; name: string }> = {
	1: {
		bar: "bg-amber-500",
		icon: "text-amber-700 dark:text-amber-500",
		name: "1st place",
	},
	2: {
		bar: "bg-slate-400",
		icon: "text-slate-500 dark:text-slate-400",
		name: "2nd place",
	},
	3: { bar: "bg-[#c47b3f]", icon: "text-[#c47b3f]", name: "3rd place" },
};

/** Bar fill for a place; options off the podium keep the plain shade. */
export const placeBar = (place: Place | undefined, fallback: string): string =>
	place ? METAL[place].bar : fallback;

export function PlaceTrophy({
	place,
	className,
}: {
	place: Place | undefined;
	className?: string;
}) {
	if (!place) {
		return null;
	}
	const metal = METAL[place];
	return (
		<TrophyIcon
			aria-label={metal.name}
			className={cn("shrink-0", metal.icon, className)}
			role="img"
		/>
	);
}
