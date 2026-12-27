import type { SeasonBadgeKind } from "@hype/contracts/progression";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { type SeasonLook, seasonAt } from "@/components/seasons/season-look";
import { seasonTheme } from "@/components/seasons/season-theme";
import { formatNumberFull } from "@/lib/format";
import { LevelBadge } from "./level-badge";
import { HollySprig } from "./xmas-motif";
import "@/seasons.css";
import "@/xmas-season.css";

/** The badges the seasons API gives out at season end. */
export type SeasonBadgeArtKind = SeasonBadgeKind;

const PLACES = {
	top1: { metal: "gold", text: "#1", label: "Season champion" },
	top10: { metal: "silver", text: "10", label: "Top 10" },
	top100: { metal: "bronze", text: "100", label: "Top 100" },
} as const;

const SIZES = { sm: 40, md: 64, lg: 96 } as const;

/**
 * The art for a season badge: a medal on a ribbon in the season's colour.
 * Placements are round medals (gold #1, silver top 10, bronze top 100); level
 * milestones are the level hex in its metal. Styles: `.season-medal` in
 * seasons.css. The Christmas Season's medals hang from a pine and cranberry
 * ribbon with a sprig of holly, and their metal wears a cap of snow and a
 * frosted rim (xmas-season.css); the metal itself stays as it is.
 */
export function SeasonBadgeArt({
	kind,
	season,
	size = "md",
	className,
}: {
	kind: SeasonBadgeArtKind;
	season: Pick<SeasonLook, "number" | "startsAt">;
	size?: keyof typeof SIZES;
	className?: string;
}) {
	const place = kind in PLACES ? PLACES[kind as keyof typeof PLACES] : null;
	const level = place ? 0 : Number(kind.replace("level", ""));
	const xmas = seasonTheme(season).motif === "xmas";
	const label = place
		? `${place.label}, Season ${season.number}`
		: `Level ${formatNumberFull(level)}, Season ${season.number}`;
	return (
		<span
			aria-label={label}
			className={cn("season-medal", className)}
			data-season-motif={xmas ? "xmas" : undefined}
			role="img"
			style={
				{
					"--s": `${SIZES[size]}px`,
					"--season-at": `${seasonAt(season)}%`,
				} as CSSProperties
			}
		>
			<span aria-hidden="true" className="season-medal-ribbon season-paint" />
			{xmas ? <HollySprig className="season-medal-holly" /> : null}
			{place ? (
				<span
					aria-hidden="true"
					className="season-medal-disc"
					data-metal={place.metal}
					data-top={kind === "top1" ? "" : undefined}
				>
					<span className="season-medal-text">
						{kind === "top1" ? (
							place.text
						) : (
							<>
								<small>Top</small>
								{place.text}
							</>
						)}
					</span>
				</span>
			) : (
				<span aria-hidden="true" className="season-medal-hex">
					<LevelBadge level={level} size={size === "lg" ? "lg" : "md"} />
				</span>
			)}
		</span>
	);
}

/** The words for a badge kind, for captions and tooltips. */
export function seasonBadgeName(kind: SeasonBadgeArtKind): string {
	if (kind in PLACES) {
		return PLACES[kind as keyof typeof PLACES].label;
	}
	return `Level ${kind.replace("level", "")}`;
}
