import { DAILY_SCOPE_LABELS } from "@hype/contracts/daily-contract-rules";
import { Badge } from "@hype/ui/components/badge";
import type { ReactNode } from "react";

import { QualityChip } from "@/components/items/quality-chip";
import { Highlight } from "@/components/site/highlight";
import { formatCreditsFull, formatNumber } from "@/lib/format";

import { DailyContractActions } from "./daily-actions";
import { formatDateRange } from "./format";
import type { QuestSummary } from "./types";

export function HardBadge() {
	return (
		<Badge className="font-mono uppercase" variant="destructive">
			Hard
		</Badge>
	);
}

/** One quest row: description, badges, right-aligned text. */
export function QuestRow({
	quest,
	right,
	note,
	words = [],
}: {
	/** A muted line under the description. */
	note?: string;
	quest: QuestSummary;
	right: ReactNode;
	/** Searched words to mark in the description. */
	words?: readonly string[];
}) {
	return (
		<li className="flex flex-col gap-2 px-3 py-2.5">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<p className="text-sm leading-snug">
						<Highlight text={quest.description} words={words} />
						{quest.hard ? (
							<span className="ml-2 align-middle">
								<HardBadge />
							</span>
						) : null}
						{quest.rarity ? (
							<QualityChip
								className="ml-2 align-middle"
								quality={quest.rarity}
							/>
						) : null}
						{quest.plusOnly ? (
							<Badge className="ml-2 align-middle" variant="secondary">
								Titan+
							</Badge>
						) : null}
						{quest.scope ? (
							<Badge className="ml-2 align-middle" variant="secondary">
								{DAILY_SCOPE_LABELS[quest.scope]}
							</Badge>
						) : null}
					</p>
					{note ? (
						<p className="mt-0.5 text-muted-foreground text-xs">{note}</p>
					) : null}
				</div>
				<span className="flex shrink-0 items-center gap-2 font-mono text-muted-foreground text-xs tabular-nums">
					{right}
				</span>
			</div>
		</li>
	);
}

/** "Sponsored by My server, $5.00": who pays for it (#174). */
const sponsorNote = ({ sponsor }: QuestSummary): string =>
	sponsor
		? `Sponsored by ${sponsor.name}, ${formatCreditsFull(sponsor.cents)}`
		: "";

/** "January 05, 2026 to February 05, 2026 (UTC)"; nothing without dates. */
function dropDates({ endsAt, startsAt }: QuestSummary): string {
	const dates = formatDateRange(startsAt ?? "", endsAt ?? "");
	return dates && `${dates} (UTC)`;
}

/**
 * Quests without the viewer's progress (the pool): each shows its bare target,
 * the dates it drops between, and what an admin can do with it.
 */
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
					note={[sponsorNote(q), dropDates(q)].filter(Boolean).join(". ")}
					quest={q}
					right={
						<>
							<span title="Target">{formatNumber(q.points)}</span>
							<DailyContractActions quest={q} />
						</>
					}
					words={words}
				/>
			))}
		</ul>
	);
}
