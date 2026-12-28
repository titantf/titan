import { attributeDiffs, isChanged } from "@hype/contracts/balance/changes";
import {
	BAN,
	type BalanceAttribute,
	isBanned,
	LINE_TEXT,
	lineText,
} from "@hype/contracts/balance/lists";
import {
	type StatChange,
	statChange,
} from "@hype/contracts/balance/stat-words";
import type { ItemStat } from "@hype/contracts/item-details";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";

import { StatText } from "@/components/tf2/stat-lines";
import { STAT_PANEL } from "@/components/tf2/stat-panel";
import { countLabel } from "@/lib/format";

/** One value of a stat, or that there is none. */
function Value({ missing, stat }: { missing: string; stat: ItemStat | null }) {
	return stat ? (
		<StatText className="min-w-0 break-words" stat={stat} />
	) : (
		<span className="opacity-75">{missing}</span>
	);
}

/** One changed stat on its own line: what it is about, old and new. */
function ChangeLine({ after, before, label }: StatChange) {
	return (
		<li className="min-w-0">
			<span className="block break-words text-xs opacity-75">{label}</span>
			<span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
				<span className="sr-only">Old:</span>
				<Value missing="Not set" stat={before} />
				<ArrowRightIcon
					aria-hidden
					className="size-3.5 shrink-0 self-center opacity-75"
				/>
				<span className="sr-only">New:</span>
				<strong className="min-w-0 font-semibold">
					<Value missing="Removed" stat={after} />
				</strong>
			</span>
		</li>
	);
}

/** Old and new text of a subtitle side by side, with its rows as they are. */
function TextChange({
	after,
	before,
	className,
}: {
	after: string;
	before: string;
	className?: string;
}) {
	return (
		<dl className={cn("grid min-w-0 gap-2 text-sm sm:grid-cols-2", className)}>
			<div className="min-w-0">
				<dt className="py-1 text-muted-foreground text-xs">Old</dt>
				<dd className="whitespace-pre-wrap break-words">{before}</dd>
			</div>
			<div className="min-w-0">
				<dt className="py-1 text-muted-foreground text-xs">New</dt>
				<dd className="whitespace-pre-wrap break-words font-medium">{after}</dd>
			</div>
		</dl>
	);
}

/** Old and new values of a weapon, a line per changed stat; what stays is only counted. */
export function AttributeChanges({
	after,
	before,
	className,
}: {
	after: readonly BalanceAttribute[];
	before: readonly BalanceAttribute[];
	className?: string;
}) {
	const rows = attributeDiffs(before, after);
	const changed = rows.filter(isChanged);
	const stats = changed.map(statChange);
	const same = rows.length - changed.length;
	if (changed.some(({ name }) => name === BAN.name)) {
		return (
			<p className={cn("text-sm", className)}>
				{isBanned(after)
					? "Allowed until now, banned with this change."
					: "Banned until now, allowed again with this change."}
			</p>
		);
	}
	if (changed.some(({ name }) => name === LINE_TEXT)) {
		return (
			<TextChange
				after={lineText(after)}
				before={lineText(before)}
				className={className}
			/>
		);
	}
	return (
		<div className={cn("min-w-0 text-sm", className)}>
			<ul
				aria-label="Changed stats"
				className={cn(STAT_PANEL, "grid gap-1.5 px-2.5 py-2 leading-snug")}
			>
				{stats.map((stat) => (
					<ChangeLine key={stat.name} {...stat} />
				))}
			</ul>
			{same > 0 ? (
				<p className="mt-1 text-muted-foreground text-xs">
					{countLabel(same, "other stat")} {same === 1 ? "stays" : "stay"} the
					same.
				</p>
			) : null}
		</div>
	);
}
