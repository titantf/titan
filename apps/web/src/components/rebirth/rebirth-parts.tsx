import {
	REBIRTH_BADGES,
	REBIRTH_RULES,
	type RebirthBadge,
	type RebirthRecord,
} from "@hype/contracts/rebirth";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { LevelNum } from "@/components/core/num";
import { RebirthBadgeArt } from "@/components/rebirth/rebirth-badge-art";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { formatDate } from "@/lib/format";

export function Panel({
	children,
	hint,
	title,
}: {
	children: ReactNode;
	hint?: ReactNode;
	title: string;
}) {
	return (
		<section className="space-y-4 rounded-2xl bg-card p-4 sm:p-5">
			<div className="space-y-1">
				<h2 className="font-display font-extrabold text-xl uppercase leading-none">
					{title}
				</h2>
				{hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
			</div>
			{children}
		</section>
	);
}

/** Level and boost of every rebirth; the last row stands for all after it. */
export function RebirthRules({ next }: { next?: number }) {
	const last = REBIRTH_RULES.length;
	return (
		<Panel
			hint="The level counts from your last rebirth. XP over that level stays yours."
			title="Every rebirth"
		>
			<table className="w-full text-sm">
				<thead>
					<tr className="text-left text-muted-foreground text-xs">
						<th className="py-1.5 pl-3 font-medium">Rebirth</th>
						<th className="py-1.5 font-medium">Needs level</th>
						<th className="py-1.5 pr-3 text-right font-medium">
							Career XP after it
						</th>
					</tr>
				</thead>
				<tbody>
					{REBIRTH_RULES.map((rule, i) => {
						const number = i + 1;
						const current =
							next !== undefined && Math.min(next, last) === number;
						return (
							<tr
								aria-current={current ? "step" : undefined}
								className={cn(
									"*:py-2 *:first:rounded-l-lg *:last:rounded-r-lg",
									current && "*:bg-tint-strong"
								)}
								key={number}
							>
								<td className="pl-3">
									<RebirthMark count={number} size="md" />
									{number === last ? (
										<span className="ml-1.5 text-muted-foreground text-xs">
											and up
										</span>
									) : null}
									{current ? (
										<span className="ml-1.5 text-muted-foreground text-xs">
											Next
										</span>
									) : null}
								</td>
								<td className="font-semibold tabular-nums">
									<LevelNum value={rule.level} />
								</td>
								<td className="pr-3 text-right font-semibold tabular-nums">
									{rule.boost}x
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
		</Panel>
	);
}

/** Every rebirth badge, with the ones the player has in full colour. */
export function RebirthBadges({
	badges,
}: {
	/** The viewer's badges; left out for a signed-out visitor. */
	badges?: readonly RebirthBadge[];
}) {
	const shown =
		badges ?? REBIRTH_BADGES.map((rebirths) => ({ earnedAt: null, rebirths }));
	return (
		<Panel hint="Yours for good once you earn them." title="Badges">
			<ul className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-8 lg:grid-cols-4">
				{shown.map((b) => (
					<li
						className="flex flex-col items-center gap-1.5 text-center"
						key={b.rebirths}
					>
						<BadgeTrigger
							className="inline-flex"
							request={{
								family: "rebirth",
								selected: `rebirth:${b.rebirths}`,
							}}
						>
							<RebirthBadgeArt
								earned={!badges || b.earnedAt !== null}
								rebirths={b.rebirths}
							/>
						</BadgeTrigger>
						<span className="text-muted-foreground text-xs leading-tight">
							{b.rebirths} {b.rebirths === 1 ? "rebirth" : "rebirths"}
						</span>
						{b.earnedAt ? (
							<span className="inline-flex items-center gap-1 font-semibold text-emerald-700 text-xs dark:text-emerald-400">
								<CheckIcon aria-hidden="true" className="size-3" />
								Yours
							</span>
						) : null}
					</li>
				))}
			</ul>
		</Panel>
	);
}

/** Past rebirths, newest first. */
export function RebirthHistory({ rows }: { rows: readonly RebirthRecord[] }) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<Panel title="Your rebirths">
			<ul className="space-y-3">
				{rows.map((r) => (
					<li
						className="flex items-center justify-between gap-3 text-sm"
						key={r.from}
					>
						<span className="flex min-w-0 items-center gap-2.5">
							<RebirthMark count={r.to} size="md" />
							<span className="min-w-0">
								<span className="block tabular-nums">
									Level <LevelNum value={r.levelBefore} /> to{" "}
									<LevelNum value={r.levelAfter} />
								</span>
								<span className="block text-muted-foreground text-xs">
									{formatDate(r.at)}
								</span>
							</span>
						</span>
						<span className="shrink-0 text-right">
							<span className="block font-semibold">{r.boost}x career XP</span>
							<span className="block text-muted-foreground text-xs tabular-nums">
								<CurrencyAmount amount={r.spentXp} currency="xp" /> used
							</span>
						</span>
					</li>
				))}
			</ul>
		</Panel>
	);
}
