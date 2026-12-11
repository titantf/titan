"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Currency } from "@/components/core/currency-icon";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame } from "@/components/items/item-image";

import { rewardText } from "./hub-words";
import type { HubReward } from "./types";

const ICONS: Partial<Record<HubReward["kind"], Currency>> = {
	battlepassXp: "battlepass-xp",
	credits: "credits",
	gems: "gems",
	luckycoins: "luckycoins",
	xp: "xp",
};

function RewardChip({ reward }: { reward: HubReward }) {
	const currency = ICONS[reward.kind];
	return (
		<li className="bg-tint inline-flex h-7 items-center gap-1.5 rounded-md pr-2 pl-1.5 text-xs font-semibold tabular-nums">
			{currency ? (
				<CurrencyIcon className="size-4" currency={currency} />
			) : (
				<span
					className="item-frame flex size-5 items-center justify-center"
					{...itemFrame(reward.item?.quality)}
				>
					<ItemImg
						alt=""
						image={reward.item?.image}
						quality={reward.item?.quality}
						size={20}
					/>
				</span>
			)}
			{rewardText(reward)}
			{reward.kind === "credits" ? (
				<span className="sr-only"> credits</span>
			) : null}
		</li>
	);
}

/** What a contract pays, as a row of chips: currency art or item art + text. */
export function RewardRow({
	rewards,
	label = "Rewards",
	className,
}: {
	rewards: HubReward[];
	label?: string;
	className?: string;
}) {
	if (rewards.length === 0) {
		return null;
	}
	return (
		<ul aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
			{rewards.map((reward) => (
				<RewardChip key={rewardText(reward)} reward={reward} />
			))}
		</ul>
	);
}
