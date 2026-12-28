"use client";

import { Progress } from "@hype/ui/components/progress";
import { cn } from "@hype/ui/lib/utils";

import { LevelNum, Num } from "@/components/core/num";

import { LevelBadge } from "@/components/progression/level-badge";
import {
	COLLECTOR_RANKS,
	COLLECTOR_SET_BONUS,
	type CollectorKind,
	type CollectorSet,
	collectorProgress,
} from "@/components/progression/level-badge-model";

const WORDS: Record<
	CollectorKind,
	{ title: string; thing: string; set: string; sets: string; where: string }
> = {
	cards: {
		set: "series",
		sets: "series",
		thing: "cards",
		title: "Card collector",
		where: "",
	},
	items: {
		set: "section",
		sets: "sections",
		thing: "items",
		title: "Item collector",
		where: " in every section it is in",
	},
};

/**
 * A player's collector level for items (collection book) or trading cards:
 * the badge, the rank, progress to the next level and what counts toward it.
 * Worked out from the sets the page already loaded.
 */
export function CollectorPanel({
	kind,
	sets,
	unique,
	className,
}: {
	kind: CollectorKind;
	sets: readonly CollectorSet[];
	/** Different things owned, when one can be in more than one set. */
	unique?: number;
	className?: string;
}) {
	const p = collectorProgress(kind, sets, unique);
	const w = WORDS[kind];
	const real = sets.filter((s) => s.total > 0).length;
	const nextRank = COLLECTOR_RANKS[p.rank + 1];
	const levelsToRank = nextRank ? (p.rank + 1) * 5 - p.level : 0;
	return (
		<section
			aria-label={`${w.title} level`}
			className={cn(
				"flex items-center gap-4 rounded-xl bg-tint p-3 sm:p-4",
				className
			)}
		>
			<LevelBadge complete={p.complete} kind={kind} level={p.level} size={64} />
			<div className="min-w-0 flex-1 space-y-2">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3">
					<p className="font-semibold">
						{w.title} · Level <LevelNum value={p.level} />{" "}
						<span className="text-muted-foreground">
							{p.complete ? "Completionist" : COLLECTOR_RANKS[p.rank]}
						</span>
					</p>
					<p className="text-muted-foreground text-xs tabular-nums">
						<Num value={p.into} /> / <Num value={p.need} /> to level{" "}
						<LevelNum value={p.level + 1} />
					</p>
				</div>
				<Progress
					aria-label={`Progress to ${w.title.toLowerCase()} level ${p.level + 1}`}
					value={p.need > 0 ? (p.into / p.need) * 100 : 0}
				/>
				<p className="text-muted-foreground text-xs">
					<Num value={p.unique} /> unique {w.thing} · {p.setsDone} of {real}{" "}
					{w.sets} complete. Each new {w.thing.slice(0, -1)} is 1 point
					{w.where}, each finished {w.set} {COLLECTOR_SET_BONUS[kind]}.
					{nextRank && !p.complete
						? ` ${nextRank} in ${levelsToRank} ${levelsToRank === 1 ? "level" : "levels"}.`
						: ""}
				</p>
			</div>
		</section>
	);
}
