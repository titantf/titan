"use client";

// The stats of a weapon as TF2 shows them (#1818): one per line, blue for
// good, red for bad. Every place with weapon stats uses this. The colours are
// the game's, so they always stand on its dark panel, also on the light site.
// Nothing stands in front of a stat (#1884); a screen reader hears the tone.
import type { ItemStat } from "@hype/contracts/item-details";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { STAT_PANEL } from "./stat-panel";

const TONES: Record<ItemStat["tone"], string> = {
	bad: "text-[#ff4040]",
	good: "text-[#99ccff]",
	plain: "text-[#ebe2ca]",
};

/** Says good or bad to a screen reader, which can't see the colour (#1884). */
function ToneWord({ tone }: Pick<ItemStat, "tone">) {
	return tone === "plain" ? null : (
		<span className="sr-only select-none">
			{tone === "good" ? "Good: " : "Bad: "}
		</span>
	);
}

/** On a phone a longer list opens with a tap. */
const FOLDED = 5;

/** A stat, and what to say in small letters under it. */
export interface StatLine extends ItemStat {
	note?: string;
}

export interface StatLinesProps {
	className?: string;
	/** What the list is, for a screen reader. */
	label?: string;
	/** Shows this many and counts the rest, where a tap means something else. */
	max?: number;
	/** The place is TF2's dark panel already. */
	onPanel?: boolean;
	stats: readonly StatLine[];
}

/** One stat beside other things: the value of a field, old and new. */
export function StatText({
	className,
	stat,
}: {
	className?: string;
	stat: ItemStat;
}) {
	return (
		<span
			className={cn("relative", TONES[stat.tone], className)}
			data-tone={stat.tone}
		>
			<ToneWord tone={stat.tone} />
			{stat.text}
		</span>
	);
}

const moreText = (count: number) =>
	`${count} more ${count === 1 ? "stat" : "stats"}`;

export function StatLines({
	className,
	label = "Weapon stats",
	max,
	onPanel = false,
	stats,
}: StatLinesProps) {
	const [open, setOpen] = useState(false);
	if (stats.length === 0) {
		return null;
	}
	const shown = max === undefined ? stats : stats.slice(0, max);
	const rest = stats.length - shown.length;
	// One line behind a button would only move the button.
	const folds = max === undefined && stats.length > FOLDED + 1;
	return (
		<div
			className={cn(
				"min-w-0 text-sm leading-snug",
				!onPanel && [STAT_PANEL, "px-2.5 py-2"],
				className
			)}
		>
			<ul aria-label={label} className="grid gap-0.5">
				{shown.map((stat, at) => (
					<li
						className={cn(
							"relative min-w-0 break-words",
							TONES[stat.tone],
							folds && !open && at >= FOLDED && "max-sm:hidden"
						)}
						data-tone={stat.tone}
						key={stat.text}
					>
						<ToneWord tone={stat.tone} />
						{stat.text}
						{stat.note ? (
							<span className="block text-[#a49a8a] text-xs tabular-nums">
								{stat.note}
							</span>
						) : null}
					</li>
				))}
			</ul>
			{rest > 0 ? <p className="mt-0.5 opacity-75">+{moreText(rest)}</p> : null}
			{folds ? (
				<button
					aria-expanded={open}
					className="-mb-2 min-h-11 w-full text-left font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring sm:hidden"
					onClick={() => setOpen(!open)}
					type="button"
				>
					{open ? "Show fewer" : `Show ${moreText(stats.length - FOLDED)}`}
				</button>
			) : null}
		</div>
	);
}
