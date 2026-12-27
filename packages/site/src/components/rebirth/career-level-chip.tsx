"use client";

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LevelNum } from "@/components/core/num";

/*
 * The badge art is its own chunk: the chip sits on every post, comment and
 * list row, so the art must not grow each page's first load. Pages drawn on
 * the server already carry the art in their HTML; a placeholder of the same
 * size holds its place until the chunk is in, and names the button: the art
 * says "Level 9, ..." and the number beside it is hidden (#3098).
 */
const Badge = dynamic(
	() =>
		import("@/components/progression/level-badge").then((m) => m.LevelBadge),
	{
		loading: () => (
			<span className="relative inline-block h-4 w-[16.5px] shrink-0">
				<span className="sr-only">Career level</span>
			</span>
		),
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
		<span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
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
