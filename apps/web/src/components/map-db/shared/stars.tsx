import type { MapRating } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import { StarIcon } from "lucide-react";

import { formatNumber } from "@/lib/format";

import { formatStars, ratingLabel } from "./format";

const FIVE = [1, 2, 3, 4, 5] as const;

/**
 * Five stars filled to `value` (0 to 5, fractions fill part of a star), in
 * the player's accent. Decorative: pair it with text or pass `label`.
 */
export function Stars({
	value,
	label,
	className,
	starClassName = "size-3.5",
}: {
	value: number;
	label?: string;
	className?: string;
	starClassName?: string;
}) {
	const share = Math.max(0, Math.min(5, value)) / 5;
	return (
		<span
			aria-hidden={label ? undefined : true}
			aria-label={label}
			className={cn("relative inline-flex shrink-0", className)}
			role="img"
		>
			<span className="text-muted-foreground/35 inline-flex gap-0.5">
				{FIVE.map((n) => (
					<StarIcon className={cn("fill-current", starClassName)} key={n} />
				))}
			</span>
			<span
				className="text-brand-text absolute inset-y-0 left-0 inline-flex gap-0.5 overflow-hidden"
				style={{ width: `${share * 100}%` }}
			>
				{FIVE.map((n) => (
					<StarIcon
						className={cn("shrink-0 fill-current", starClassName)}
						key={n}
					/>
				))}
			</span>
		</span>
	);
}

/**
 * Stars, average and count on one line ("4.3 (812)"), or "Not rated yet".
 * Screen readers hear one sentence: "Rated 4.3 of 5 by 812 players".
 */
export function RatingLine({
	rating,
	className,
}: {
	rating: Pick<MapRating, "average" | "count">;
	className?: string;
}) {
	if (rating.count <= 0) {
		return (
			<p className={cn("text-muted-foreground text-xs", className)}>
				Not rated yet
			</p>
		);
	}
	return (
		<p
			className={cn("flex min-w-0 items-center gap-1.5 text-xs", className)}
			title={ratingLabel(rating)}
		>
			<span className="sr-only">{ratingLabel(rating)}</span>
			<Stars starClassName="size-3" value={rating.average} />
			<span aria-hidden="true" className="font-semibold tabular-nums">
				{formatStars(rating.average)}
			</span>
			<span aria-hidden="true" className="text-muted-foreground tabular-nums">
				({formatNumber(rating.count)})
			</span>
		</p>
	);
}
