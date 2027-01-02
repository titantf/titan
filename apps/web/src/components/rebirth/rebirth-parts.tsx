import {
	REBIRTH_BADGES,
	REBIRTH_RULES,
	type RebirthBadge,
	type RebirthRecord,
} from "@hype/contracts/rebirth";
import { type Level, levelsAt } from "@hype/contracts/steps";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { LevelNum } from "@/components/core/num";
import { RebirthBadgeArt } from "@/components/rebirth/rebirth-badge-art";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { Timeline } from "@/components/steps/timeline";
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

/** Level and boost of every rebirth; the last one stands for all after it. */
export function RebirthRules({
	have = 0,
}: {
	/** Rebirths the player has, with how far the next one is. */
	have?: number;
}) {
	const last = REBIRTH_RULES.length;
	const { levels } = levelsAt(
		REBIRTH_RULES.map((_, i) => i + 1),
		have
	);
	return (
		<Panel
			hint="The level counts from your last rebirth. XP over that level stays yours."
			title="Every rebirth"
		>
			<Timeline
				label="Every rebirth"
				noun="Rebirth"
				stops={REBIRTH_RULES.map((rule, i) => {
					const number = i + 1;
					return {
						...(levels[i] as Level),
						art: <RebirthMark count={number} size="md" />,
						id: String(number),
						over: (
							<>
								<span className="block font-semibold">
									R{number}
									{number === last ? " and up" : null}
								</span>
								Level <LevelNum value={rule.level} />
							</>
						),
						under: `${rule.boost}x career XP`,
					};
				})}
			/>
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
