import type { SeasonDto, SeasonStandingDto } from "@hype/contracts/progression";
import {
	chestText,
	placeText,
	SEASON_REWARD_TIERS,
	SEASON_REWARD_TOP,
	type SeasonRankDto,
	type SeasonRewardTier,
	seasonRewardTier,
} from "@hype/contracts/season-rewards";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	ClockIcon,
	type LucideIcon,
	MapPinIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ViewerDate } from "@/components/core/viewer-date";
import { type PlaceMark, placeMark } from "@/components/seasons/reward-place";
import { SeasonRewardWords } from "@/components/seasons/reward-words";
import {
	SeasonRankBadge,
	SeasonRosette,
} from "@/components/seasons/season-rank-badge";
import {
	type SeasonState,
	seasonState,
} from "@/components/seasons/season-state";
import { formatNumberFull } from "@/lib/format";

/** The one engraving that all the badges of the section share. */
const ROSETTE = "season-rewards-rosette";

/** The mark on the viewer's tier. Only a paid one gets the tick and green. */
const PLACE_MARK: Record<PlaceMark, { Icon: LucideIcon; text: string }> = {
	counting: { Icon: ClockIcon, text: "Your place so far" },
	final: { Icon: ClockIcon, text: "Your final place" },
	now: { Icon: MapPinIcon, text: "Your place now" },
	paid: { Icon: CheckIcon, text: "Paid to you" },
};

const places = (t: SeasonRewardTier) =>
	t.from === t.to
		? placeText(t.from)
		: `${placeText(t.from)} to ${placeText(t.to)}`;

/** What one place of the tier gets, the first part of it in bold. */
function money(t: SeasonRewardTier): ReactNode {
	return t.gems > 0 ? (
		<CurrencyAmount amount={t.gems} currency="gems" />
	) : (
		<CurrencyAmount amount={t.creditsCents} currency="credits" />
	);
}

/** Totals a season pays when all 100 places are filled. */
function totals() {
	let gems = 0;
	let cents = 0;
	let xp = 0;
	let chests = 0;
	for (const t of SEASON_REWARD_TIERS) {
		const n = t.to - t.from + 1;
		gems += t.gems * n;
		cents += t.creditsCents * n;
		xp += t.xp * n;
		chests += t.chests.count * n;
	}
	return (
		<>
			<CurrencyAmount amount={gems} currency="gems" />,{" "}
			<CurrencyAmount amount={cents} currency="credits" />,{" "}
			<CurrencyAmount amount={xp} currency="xp" /> and{" "}
			{formatNumberFull(chests)} chests
		</>
	);
}

/** The viewer's place for the card, and what it earns (or earned). */
function placeLine(
	mine: SeasonStandingDto | null,
	paid: SeasonRankDto | null,
	state: SeasonState
): { rank: number | null; text: ReactNode } {
	if (paid) {
		return {
			rank: paid.rank,
			text: (
				<>
					You finished {placeText(paid.rank)} and were paid{" "}
					<SeasonRewardWords reward={paid.reward} />.
				</>
			),
		};
	}
	if (mine && mine.rank < 1) {
		// Rank 0: left out of the season standings by staff.
		return {
			rank: null,
			text: "This account is left out of the season standings and rewards.",
		};
	}
	const inTop = mine !== null && mine.rank <= SEASON_REWARD_TOP;
	if (state === "counting") {
		return mine
			? {
					rank: inTop ? mine.rank : null,
					text: `You were ${placeText(mine.rank)} at the last count. The final results are being counted.`,
				}
			: { rank: null, text: "You earned no season XP in this season." };
	}
	if (state === "final") {
		return inTop
			? { rank: mine.rank, text: `You finished ${placeText(mine.rank)}.` }
			: {
					rank: null,
					text: "You did not finish in the top 100 of this season.",
				};
	}
	if (!mine) {
		return {
			rank: null,
			text: "Earn season XP to get on the board and play for a place in the top 100.",
		};
	}
	const tier = seasonRewardTier(mine.rank);
	return tier
		? {
				rank: mine.rank,
				text: (
					<>
						You are {placeText(mine.rank)} right now. If the season ended now,
						you would get <SeasonRewardWords reward={tier} />.
					</>
				),
			}
		: {
				rank: null,
				text: `You are ${placeText(mine.rank)} right now. Reach the top 100 to earn a reward.`,
			};
}

/** The viewer's line: what their place earns now, or what it was paid. */
function YourPlace({
	mine,
	paid,
	season,
}: {
	mine: SeasonStandingDto | null;
	paid: SeasonRankDto | null;
	season: SeasonDto;
}) {
	const { rank, text } = placeLine(mine, paid, seasonState(season));
	return (
		<div className="flex items-center gap-4 rounded-xl bg-card p-4">
			{rank ? (
				<SeasonRankBadge
					rank={rank}
					rosette={ROSETTE}
					season={season}
					size="md"
				/>
			) : null}
			<p className="text-sm">
				<span className="block font-semibold">Your place</span>
				<span className="text-muted-foreground">{text}</span>
			</p>
		</div>
	);
}

/**
 * The Seasons page section on the top 100 rewards: the tiers with a sample
 * rank badge each, what the viewer's place earns (or was paid), and when the
 * season was paid. Server rendered from the shared tier table.
 */
export function SeasonRewards({
	mine,
	paid,
	season,
	signedIn,
}: {
	/** The viewer's standing in this season (global board), if any. */
	mine: SeasonStandingDto | null;
	/** The viewer's paid rank badge of this season, if any. */
	paid: SeasonRankDto | null;
	season: SeasonDto;
	signedIn: boolean;
}) {
	const { rewardsPaidAt } = season;
	const state = seasonState(season);
	const place = placeMark({ rewardsPaidAt, state }, mine, paid);
	let intro: ReactNode = `When Season ${season.number} ends, the final top 100 of the global board are paid once, by place, and keep a rank badge with their exact place. Tied players share the place and its reward.`;
	if (state === "counting") {
		intro = `Season ${season.number} is over and its results are being counted. The final top 100 are paid by place soon after, and keep a rank badge with their exact place.`;
	} else if (state === "final") {
		intro = rewardsPaidAt ? (
			<>
				Paid on <ViewerDate at={rewardsPaidAt} /> to the final top 100 of Season{" "}
				{season.number}. Each of them keeps a rank badge with their exact place.
			</>
		) : (
			`The final top 100 of Season ${season.number} are paid by place a few minutes after the end, and keep a rank badge with their exact place.`
		);
	}
	return (
		<section aria-labelledby="season-rewards" className="space-y-4">
			<SeasonRosette id={ROSETTE} season={season.number} />
			<div className="space-y-1">
				<h2 className="font-bold text-lg" id="season-rewards">
					Top 100 rewards
				</h2>
				<p className="text-muted-foreground text-sm">{intro}</p>
			</div>
			{signedIn ? <YourPlace mine={mine} paid={paid} season={season} /> : null}
			<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{SEASON_REWARD_TIERS.map((t) => {
					const mark = place?.tier === t ? PLACE_MARK[place.mark] : null;
					return (
						<li
							className={cn(
								"flex items-center gap-3 rounded-xl p-3",
								mark ? "bg-muted" : "bg-card"
							)}
							key={t.from}
						>
							<SeasonRankBadge
								rank={t.from}
								rosette={ROSETTE}
								season={season}
								size="md"
							/>
							<div className="min-w-0 space-y-0.5 text-sm">
								<p className="flex flex-wrap items-center gap-x-2 font-semibold">
									{t.name}
									<span className="font-normal text-muted-foreground tabular-nums">
										{places(t)}
									</span>
								</p>
								<p className="font-semibold tabular-nums">{money(t)}</p>
								<p className="text-muted-foreground">
									{t.xp > 0 ? (
										<>
											<CurrencyAmount amount={t.xp} currency="xp" /> and{" "}
										</>
									) : null}
									{chestText(t.chests)}
								</p>
								{mark ? (
									<p
										className={cn(
											"inline-flex items-center gap-1 font-semibold text-xs",
											paid && "text-emerald-700 dark:text-emerald-400"
										)}
									>
										<mark.Icon aria-hidden="true" className="size-3" />
										{mark.text}
									</p>
								) : null}
							</div>
						</li>
					);
				})}
			</ul>
			<p className="text-muted-foreground text-xs">
				A full top 100 is paid {totals()} per season. Gems and credits go to
				your wallet, XP to your profile level (not season XP), chests to your
				inventory, and you get a notification. Banned accounts are not paid.
			</p>
		</section>
	);
}
