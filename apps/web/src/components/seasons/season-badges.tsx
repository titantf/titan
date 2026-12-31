import type { SeasonBadgeKind } from "@hype/contracts/progression";
import { CheckIcon } from "lucide-react";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LEVEL_TIERS, type SeasonLook } from "@/components/seasons/season-look";
import { formatNumberFull } from "@/lib/format";
import { LevelBadge } from "./level-badge";
import { SeasonBadgeArt, seasonBadgeName } from "./season-badge-art";

/** Every badge a season gives out, in the order the API names them. */
const KINDS: readonly SeasonBadgeKind[] = [
	"top1",
	"top10",
	"top100",
	"level5",
	"level15",
	"level30",
	"level50",
];

/**
 * The badges a season hands out at its end: places on the global board and
 * level milestones. Badges the viewer earned in this season get a tick.
 */
export function SeasonBadges({
	season,
	earned,
}: {
	season: SeasonLook;
	/** The viewer's badge kinds for this season (empty when signed out). */
	earned: ReadonlySet<SeasonBadgeKind>;
}) {
	const frozen = season.status === "frozen";
	return (
		<section aria-labelledby="season-badges" className="space-y-4">
			<div className="space-y-1">
				<h2 className="font-bold text-lg" id="season-badges">
					Badges
				</h2>
				<p className="text-muted-foreground text-sm">
					{frozen
						? `Given out when Season ${season.number} ended, for the final rank and level.`
						: "Given out when the season ends, for your final rank and level."}
				</p>
			</div>
			<ul className="flex flex-wrap gap-x-4 gap-y-5">
				{KINDS.map((kind) => {
					const mine = earned.has(kind);
					return (
						<li
							className="flex w-20 flex-col items-center gap-1.5 text-center"
							key={kind}
						>
							<SeasonBadgeArt kind={kind} season={season} size="md" />
							<span className="text-muted-foreground text-xs leading-tight">
								{seasonBadgeName(kind)}
							</span>
							{mine ? (
								<span className="inline-flex items-center gap-1 font-semibold text-emerald-700 text-xs dark:text-emerald-400">
									<CheckIcon aria-hidden="true" className="size-3" />
									Yours
								</span>
							) : null}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

/** The metal a season level is struck in, from Tin to Australium. */
export function LevelMetals() {
	return (
		<section aria-labelledby="season-metals" className="space-y-4">
			<div className="space-y-1">
				<h2 className="font-bold text-lg" id="season-metals">
					Level metals
				</h2>
				<p className="text-muted-foreground text-sm">
					Level n needs 1,000 + 250 x (n - 1) season XP to reach the next one.
				</p>
			</div>
			<ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-6 gap-y-4 md:flex md:flex-wrap">
				{LEVEL_TIERS.map((tier) => (
					<li className="flex items-center gap-3" key={tier.id}>
						<BadgeTrigger
							className="inline-flex"
							request={{ family: "season" }}
						>
							<LevelBadge level={tier.from} size="md" />
						</BadgeTrigger>
						<span className="text-sm leading-tight">
							<span className="block font-semibold">{tier.name}</span>
							<span className="text-muted-foreground">
								From level {formatNumberFull(tier.from)}
							</span>
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}
