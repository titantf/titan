import { Badge } from "@hype/ui/components/badge";
import { Progress } from "@hype/ui/components/progress";
import type { ReactNode } from "react";

import { Highlight } from "@/components/site/highlight";
import { formatNumber } from "@/lib/format";

import type { QuestSummary } from "./types";

export function HardBadge() {
	return (
		<Badge className="font-mono uppercase" variant="destructive">
			Hard
		</Badge>
	);
}

/** One quest row: description, HARD badge, right-aligned progress text. */
export function QuestRow({
	quest,
	right,
	progress,
	words = [],
}: {
	quest: QuestSummary;
	right: ReactNode;
	progress?: number;
	/** Searched words to mark in the description. */
	words?: readonly string[];
}) {
	return (
		<li className="flex flex-col gap-2 px-3 py-2.5">
			<div className="flex items-start justify-between gap-3">
				<p className="min-w-0 text-sm leading-snug">
					<Highlight text={quest.description} words={words} />
					{quest.hard ? (
						<span className="ml-2 align-middle">
							<HardBadge />
						</span>
					) : null}
				</p>
				<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
					{right}
				</span>
			</div>
			{progress === undefined ? null : (
				<Progress
					aria-label="Quest progress"
					className="[&_[data-slot=progress-track]]:h-1"
					value={
						quest.points > 0
							? Math.min(100, Math.round((progress / quest.points) * 100))
							: 0
					}
				/>
			)}
		</li>
	);
}

/** Quests without the viewer's progress (the pool): each shows its bare target. */
export function UnknownProgressList({
	quests,
	words,
}: {
	quests: QuestSummary[];
	words?: readonly string[];
}) {
	return (
		<ul className="divide-y">
			{quests.map((q) => (
				<QuestRow
					key={q.id}
					quest={q}
					right={<span title="Target">{formatNumber(q.points)}</span>}
					words={words}
				/>
			))}
		</ul>
	);
}
