import { cn } from "@hype/ui/lib/utils";

function Mark({
	className,
	short,
	words,
}: {
	className: string;
	short: string;
	words: string;
}) {
	return (
		<span
			className={cn(
				"rounded-full px-1.5 py-0.5 font-bold text-[10px] tabular-nums leading-none",
				className
			)}
		>
			<span aria-hidden>{short}</span>
			<span className="sr-only">{words}</span>
		</span>
	);
}

/**
 * The place of a run on its board, WR for the first, and PR on a player's own
 * best: the MvM runs and the Deathrun records.
 */
export function RunMarks({
	personalBest,
	rank,
}: {
	personalBest?: boolean;
	rank?: number;
}) {
	if (rank === undefined && !personalBest) {
		return null;
	}
	return (
		<span className="mt-1 flex justify-end gap-1">
			{rank === 1 ? (
				<Mark
					className="bg-brand text-brand-foreground"
					short="WR"
					words="World record"
				/>
			) : null}
			{rank !== undefined && rank > 1 ? (
				<Mark
					className="bg-foreground/10 text-foreground"
					short={`#${rank}`}
					words={`Rank ${rank}`}
				/>
			) : null}
			{personalBest ? (
				<Mark
					className="bg-brand/15 text-brand-text"
					short="PR"
					words="Personal record"
				/>
			) : null}
		</span>
	);
}
