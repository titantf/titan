"use client";

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LevelNum } from "@/components/core/num";
import { optionalPart } from "@/lib/optional-part";

/** The badge's place, with its name, while the art is not there. */
function BadgePlace() {
	return (
		<span className="relative inline-block h-4 w-[16.5px] shrink-0">
			<span className="sr-only">Career level</span>
		</span>
	);
}

/*
 * The badge art is its own chunk: the chip sits on every post, comment and
 * list row, so the art must not grow each page's first load. Pages drawn on
 * the server already carry the art in their HTML; a placeholder of the same
 * size holds its place until the chunk is in, and names the button: the art
 * says "Level 9, ..." and the number beside it is hidden (#3098). It stays
 * when the chunk does not load.
 */
const Badge = dynamic(
	() =>
		optionalPart(
			import("@/components/progression/level-badge").then((m) => m.LevelBadge),
			BadgePlace
		),
	{
		loading: () => <BadgePlace />,
	}
);

/**
 * A player's career level: the small level badge and the number, after a
 * rebirth the plain current level (#1916). The one level display for authors,
 * members and list rows. A press opens the badge window on the career badges
 * (#773); `steamId`, `name` and `rebirths` let it show whose they are.
 */
export function CareerLevelChip({
	className,
	level,
	name,
	rebirths,
	steamId,
}: {
	className?: string;
	level: number;
	name?: string | null;
	rebirths?: number | null;
	steamId?: string | null;
}) {
	const n = Math.max(1, Math.floor(level) || 1);
	const request = { career: n, name, rebirths, steamId };
	return (
		// In the middle of its line: on the baseline it stands too high in a cell.
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 align-middle",
				className
			)}
		>
			<BadgeTrigger
				className="inline-flex items-center gap-1 font-semibold text-muted-foreground text-xs tabular-nums leading-none"
				request={{ ...request, family: "career" }}
			>
				<Badge kind="career" level={n} showNumber={false} size={16} />
				<span aria-hidden>
					<LevelNum value={n} />
				</span>
			</BadgeTrigger>
		</span>
	);
}
