"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";

import { ItemImg, QualityDot } from "@/components/items/item-image";

import type { RewardView } from "./types";

export function RewardTile({ reward }: { reward: RewardView }) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span className="bg-muted/40 relative inline-flex size-12 shrink-0 items-center justify-center rounded-md border" />
				}
			>
				<ItemImg
					alt={plainText(reward.name)}
					className="size-10"
					image={reward.image}
					quality={reward.quality}
					size={40}
				/>
				<QualityDot
					className="absolute top-1 left-1 size-1.5"
					quality={reward.quality}
				/>
				{reward.quantity > 1 && reward.type !== "Display" ? (
					<span className="bg-background absolute -right-1.5 -bottom-1.5 rounded-full border px-1 font-mono text-[10px] tabular-nums">
						{reward.quantity.toLocaleString("en-US")}
					</span>
				) : null}
			</TooltipTrigger>
			<TooltipContent className="block max-w-64 space-y-1">
				<p className="font-medium">{reward.label}</p>
				{reward.description ? (
					<p className="whitespace-pre-line opacity-80">{reward.description}</p>
				) : null}
			</TooltipContent>
		</Tooltip>
	);
}

export function RewardList({
	rewards,
	empty = "There are no rewards.",
}: {
	empty?: string;
	rewards: RewardView[];
}) {
	if (rewards.length === 0) {
		return <p className="text-muted-foreground text-xs">{empty}</p>;
	}
	return (
		<div className="flex flex-wrap gap-2.5">
			{rewards.map((r) => (
				<RewardTile key={`${r.itemId}:${r.quantity}`} reward={r} />
			))}
		</div>
	);
}
