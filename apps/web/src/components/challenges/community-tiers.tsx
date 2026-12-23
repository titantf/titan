import {
	COMMUNITY_GOAL_REWARD,
	COMMUNITY_REWARD_TIERS,
	communityPlacesText,
	communityRewardText,
	communityRewardTier,
} from "@hype/contracts/community-rewards";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { useId } from "react";

import { CommunityRewardTiles, type RewardArt } from "./community-reward-tiles";

/**
 * What each place of the community week earns (#1406), from the table the
 * payout uses, in pictures and words, with the viewer's own tier marked. In a
 * week from before the places it says when they start.
 */
export function CommunityTiers({
	art,
	byPlace,
	rank,
}: {
	art: RewardArt;
	byPlace: boolean;
	/** The viewer's place now; null without points or signed out. */
	rank: number | null;
}) {
	const titleId = useId();
	const mine = byPlace && rank !== null ? communityRewardTier(rank) : null;
	return (
		<section aria-labelledby={titleId} className="mt-5">
			<h3 className="font-bold text-base" id={titleId}>
				Rewards by place
			</h3>
			<p className="mt-1 text-muted-foreground text-sm">
				{byPlace
					? `The goal has to be met. Everyone who helped gets a ${COMMUNITY_GOAL_REWARD} right then, and the rest of their place's reward when the week ends. Tied players share the place and its reward.`
					: `These start with the next week. This week, everyone who helps gets a ${COMMUNITY_GOAL_REWARD} when the goal is met.`}
			</p>
			<ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{COMMUNITY_REWARD_TIERS.map((tier) => (
					<li
						className={cn(
							"min-w-0 space-y-2 rounded-xl p-3 text-sm",
							tier === mine ? "bg-brand/20" : "bg-tint"
						)}
						key={tier.from}
					>
						<div className="flex flex-wrap items-center justify-between gap-x-3">
							<p className="text-muted-foreground tabular-nums">
								{communityPlacesText(tier)}
							</p>
							{tier === mine ? (
								<p className="inline-flex items-center gap-1 font-semibold text-emerald-700 text-xs dark:text-emerald-400">
									<CheckIcon aria-hidden="true" className="size-3" />
									Your place now
								</p>
							) : null}
						</div>
						<CommunityRewardTiles art={art} reward={tier} />
						<p className="font-semibold tabular-nums">
							{communityRewardText(tier)}
						</p>
					</li>
				))}
			</ul>
		</section>
	);
}
