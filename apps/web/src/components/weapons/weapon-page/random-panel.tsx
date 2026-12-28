import type {
	WeaponRandom,
	WeaponRandomStat,
	WeaponRandomTier,
} from "@hype/contracts/weapons/dex";

import { Fold } from "@/components/core/fold";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { StatLines } from "@/components/tf2/stat-lines";
import { countLabel } from "@/lib/format";

import { TIER_NAMES } from "../weapondex/dex-list";
import { chanceText } from "./weapon-words";

/** "2 good stats", "1 to 3 good stats". */
const goodStatsText = ({ max, min }: WeaponRandomTier["goodStats"]): string =>
	min === max
		? countLabel(max, "good stat")
		: `${min} to ${countLabel(max, "good stat")}`;

/** What the tier takes over from its robot; a Base has none. */
const ROBOT_TEXT: Partial<Record<WeaponRandomTier["tier"], string>> = {
	exotic:
		"Also has the attributes, health, size and look of one of these robots, each as likely:",
	mythic: "Also has the attributes of one of these robots, each as likely:",
};

function Tier({ goodStats, robots, tier }: WeaponRandomTier) {
	const special = tier === "exotic" ? ", and one special effect" : "";
	const robotText = ROBOT_TEXT[tier];
	return (
		<li className="space-y-1 py-3 text-sm">
			<h3 className="font-semibold">{TIER_NAMES[tier]}</h3>
			<p>
				{goodStatsText(goodStats)}
				{special}.
			</p>
			{robotText && robots.length > 0 ? (
				<>
					<p className="text-muted-foreground">{robotText}</p>
					<Fold limit={96}>
						<p className="wrap-anywhere">{robots.join(", ")}</p>
					</Fold>
				</>
			) : null}
		</li>
	);
}

function StatGroup({
	stats,
	title,
}: {
	stats: readonly WeaponRandomStat[];
	title: string;
}) {
	return stats.length > 0 ? (
		<div className="space-y-2">
			<h3 className="font-semibold text-sm">{title}</h3>
			<StatLines
				label={title}
				stats={stats.map(({ good, text }) => ({
					text,
					tone: good ? ("good" as const) : ("bad" as const),
				}))}
			/>
		</div>
	) : null;
}

/** The stats that a copy from a find or a chest can be rolled with. */
export function RandomPanel({ random }: { random: WeaponRandom }) {
	const { badChancePct, stats, tiers } = random;
	const usual = stats.filter(({ special }) => !special);
	return (
		<section aria-labelledby="weapon-random" className={PANEL}>
			<h2 className={PANEL_TITLE} id="weapon-random">
				Random stats
			</h2>
			<p className="mt-3 text-muted-foreground text-sm">
				A copy that you find or get from a chest has random stats on top of its
				own.{" "}
				{badChancePct > 0
					? `${chanceText(badChancePct)} of them also have one bad stat.`
					: null}
			</p>
			<ul className="mt-1 divide-y divide-border">
				{tiers.map((tier) => (
					<Tier key={tier.tier} {...tier} />
				))}
			</ul>
			<div className="mt-2 space-y-4">
				<StatGroup
					stats={usual.filter(({ good }) => good)}
					title="Good stats it can have"
				/>
				<StatGroup
					stats={usual.filter(({ good }) => !good)}
					title="Bad stats it can have"
				/>
				<StatGroup
					stats={stats.filter(({ special }) => special)}
					title="Special effects, only on an Exotic"
				/>
			</div>
		</section>
	);
}
