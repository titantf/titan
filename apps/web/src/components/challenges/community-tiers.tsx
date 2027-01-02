import {
	COMMUNITY_REWARD_TIERS,
	communityGoalText,
	communityPlacesText,
	communityRewardText,
	communityRewardTier,
	multiplyCommunityReward,
} from "@hype/contracts/community-rewards";
import type { Level } from "@hype/contracts/steps";
import { CheckIcon } from "lucide-react";
import { useId } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { Timeline } from "@/components/steps/timeline";
import { CommunityRewardTiles, type RewardArt } from "./community-reward-tiles";
import "@/community.css";

/** "Rewards are x1.5 this week, ..." or nothing in a week that pays x1 (#148). */
function multiplierNote(multiplier: number): string {
	if (multiplier === 1) {
		return "";
	}
	const note = ` Rewards are x${multiplier} this week, already counted in here.`;
	return Number.isInteger(multiplier)
		? note
		: `${note} Half a chest is paid as one chest a tier lower.`;
}

/** Places climb from the last to the first: those under the viewer's are passed. */
function levelOf(i: number, mine: number): Level {
	if (i === mine) {
		return { reached: true, share: 0, state: "current" };
	}
	return i < mine
		? { reached: false, share: 1, state: "done" }
		: { reached: false, share: 0, state: "next" };
}

/**
 * What each place of the community week earns (#1406), from the table the
 * payout uses, in pictures and words, on a timeline up to the first place (#7003)
 * with the viewer's own marked. In a week from before the places it says when
 * they start.
 */
export function CommunityTiers({
	art,
	byPlace,
	multiplier,
	rank,
}: {
	art: RewardArt;
	byPlace: boolean;
	/** The week's reward multiplier (#148). */
	multiplier: number;
	/** The viewer's place now; null without points or signed out. */
	rank: number | null;
}) {
	const titleId = useId();
	const mine = byPlace && rank !== null ? communityRewardTier(rank) : null;
	const tiers = COMMUNITY_REWARD_TIERS.map((tier) => ({
		reward: multiplyCommunityReward(tier, multiplier),
		tier,
	})).toReversed();
	const at = tiers.findIndex(({ tier }) => tier === mine);
	return (
		<section aria-labelledby={titleId} className="cg-card">
			<h3 className="font-bold text-base" id={titleId}>
				Rewards by place
			</h3>
			<p className="mt-1 text-muted-foreground text-sm">
				{byPlace
					? `The goal has to be met. Everyone who helped gets ${communityGoalText(multiplier)} right then, and the rest of their place's reward when the week ends. Tied players share the place and its reward.${multiplierNote(multiplier)}`
					: `These start with the next week. This week, everyone who helps gets ${communityGoalText(multiplier)} when the goal is met.`}
			</p>
			<Timeline
				className="mt-3 [--tl-min:9.5rem]"
				label="Rewards by place"
				noun="Place"
				stops={tiers.map(({ reward, tier }, i) => ({
					...levelOf(i, at),
					id: String(tier.from),
					mark: tier.from,
					over: (
						<span className="font-semibold text-sm tabular-nums">
							{communityPlacesText(tier)}
						</span>
					),
					under: (
						<div className="flex flex-col items-center gap-2">
							<CommunityRewardTiles art={art} reward={reward} />
							<p className="font-semibold text-sm tabular-nums">
								<CurrencyText>{communityRewardText(reward)}</CurrencyText>
							</p>
							{i === at ? (
								<p className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
									<CheckIcon aria-hidden="true" className="size-3" />
									Your place now
								</p>
							) : null}
							{i < at ? <p className="text-muted-foreground">Passed</p> : null}
						</div>
					),
				}))}
			/>
		</section>
	);
}
