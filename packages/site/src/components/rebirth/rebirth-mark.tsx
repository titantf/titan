"use client";

import { rebirthBoost } from "@hype/contracts/rebirth";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/*
 * The badge art is its own chunk: the "ready to rebirth" card carries the mark
 * on the home page, so the art must not grow a page's first load. Pages drawn on
 * the server already carry the art in their HTML; until the chunk is in, the
 * holder below keeps the badge's room.
 */
const Art = dynamic(
	() =>
		optionalPart(
			import("@/components/rebirth/rebirth-badge-art").then(
				(m) => m.RebirthBadgeArt
			)
		),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

/**
 * Pixels of the badge, and the room it takes in the line: the flames reach
 * past the line (negative margin), so a row keeps the height it had with
 * text alone.
 */
const SIZES = {
	lg: { box: "-my-0.5 size-8", px: 32 },
	md: { box: "-my-[3px] size-[26px]", px: 26 },
	sm: { box: "-my-[3px] size-[22px]", px: 22 },
} as const;

/** "4 rebirths, 3x career XP". */
export const rebirthWords = (count: number): string =>
	`${count} ${count === 1 ? "rebirth" : "rebirths"}, ${rebirthBoost(count)}x career XP`;

/**
 * The rebirth badge the player earned, small, with the number of rebirths on
 * the coin: for the Rebirth page and its cards only, never beside a player's
 * name or level (#1916). Nothing without a rebirth. The art has its own colours: the same in every theme.
 */
export function RebirthMark({
	className,
	count,
	size = "sm",
}: {
	className?: string;
	count: number | null | undefined;
	size?: keyof typeof SIZES;
}) {
	const n = Math.floor(count ?? 0);
	if (!(n > 0)) {
		return null;
	}
	const { box, px } = SIZES[size];
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center justify-center align-middle",
				box,
				className
			)}
		>
			<Art compact label={rebirthWords(n)} rebirths={n} size={px} />
		</span>
	);
}
