import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { tierFor } from "@/components/seasons/season-look";
import { formatNumber, formatNumberFull } from "@/lib/format";
import "@/seasons.css";
import "@/xmas-season.css";

const SIZES = { xs: 18, sm: 24, md: 36, lg: 64, xl: 112 } as const;

/**
 * A season level as a struck hex in its metal: Tin, Bronze (5), Silver (15),
 * Gold (30), Australium (50, the 2026 gradient, which drifts on a large one).
 * Styles: `.level-badge` in seasons.css.
 */
export function LevelBadge({
	level,
	size = "sm",
	className,
	pop = false,
	motif,
}: {
	level: number;
	size?: keyof typeof SIZES;
	className?: string;
	/** Plays the struck-coin pop once (level-up moments). */
	pop?: boolean;
	/**
	 * The season's dressing: "xmas" frosts the rim and caps the hex with snow
	 * (xmas-season.css). Inside a Christmas hero or medal it comes on its own.
	 */
	motif?: "xmas" | null;
}) {
	const tier = tierFor(level);
	const shown = formatNumber(level);
	const digits = shown.length;
	return (
		<span
			aria-label={`Level ${formatNumberFull(level)}, ${tier.name}`}
			className={cn("level-badge", className)}
			data-digits={Math.min(digits, 4)}
			data-large={SIZES[size] >= SIZES.lg ? "" : undefined}
			data-pop={pop ? "" : undefined}
			data-season-motif={motif ?? undefined}
			data-tier={tier.id}
			role="img"
			style={{ "--s": `${SIZES[size]}px` } as CSSProperties}
		>
			<span className="level-badge-face">
				<span className="level-badge-num">{shown}</span>
			</span>
		</span>
	);
}
