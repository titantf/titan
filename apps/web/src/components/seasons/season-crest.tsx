import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import {
	type SeasonLook,
	seasonAt,
	seasonMonth,
} from "@/components/seasons/season-look";
import { seasonTheme } from "@/components/seasons/season-theme";
import { HollySprig, WaxSeal } from "./xmas-motif";
import "@/seasons.css";
import "@/xmas-season.css";

const SIZES = { sm: 44, md: 72, lg: 128, xl: 184 } as const;

/**
 * A season's banner: a hanging pennant painted with that month's spot on the
 * 2026 gradient, the season number struck large. Styles: `.season-crest` in
 * seasons.css. The Christmas Season's banner is pine velvet with gold
 * stitching, snow on its rail, holly, and a wax seal on its tail
 * (xmas-season.css).
 */
export function SeasonCrest({
	season,
	size = "md",
	className,
}: {
	season: Pick<SeasonLook, "number" | "startsAt">;
	size?: keyof typeof SIZES;
	className?: string;
}) {
	const month = seasonMonth(season);
	const xmas = seasonTheme(season).motif === "xmas";
	return (
		<span
			aria-label={`Season ${season.number}${xmas ? ", the Christmas Season" : ""}${month ? `, ${month}` : ""}`}
			className={cn("season-crest", className)}
			data-season-motif={xmas ? "xmas" : undefined}
			data-size={size}
			role="img"
			style={
				{
					"--s": `${SIZES[size]}px`,
					"--season-at": `${seasonAt(season)}%`,
				} as CSSProperties
			}
		>
			<span className="season-crest-cloth season-paint">
				<span className="season-crest-kicker">Season</span>
				<span className="season-crest-num">{season.number}</span>
				{size === "sm" ? null : (
					<span className="season-crest-month">{month}</span>
				)}
			</span>
			{xmas ? (
				<>
					<HollySprig className="season-crest-holly" />
					<WaxSeal className="season-crest-seal" />
				</>
			) : null}
		</span>
	);
}
