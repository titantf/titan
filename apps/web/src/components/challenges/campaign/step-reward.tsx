"use client";

import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, TrophyIcon } from "lucide-react";

import { PlusCrest } from "@/components/commerce/plus-crest";
import { qualityTextColor } from "@/lib/name-color";

import type { RewardView } from "../types";
import { LaterRewardTile } from "./later-pictures";
import { RewardAmount } from "./reward-amount";

/** The small green check of a reward that was paid. */
function Paid() {
	return (
		<span className="absolute -top-1 -left-1 flex size-4 items-center justify-center rounded-full bg-success text-background">
			<CheckIcon aria-hidden="true" className="size-3" strokeWidth={3} />
			<span className="sr-only">Paid</span>
		</span>
	);
}

/**
 * A step with no reward of its own: what finishing it is for. Only the trophy
 * where every step is like that: the bonus under them says it once.
 */
function TowardBonus({ every }: { every: boolean }) {
	if (every) {
		return (
			<span className="shrink-0" title="Counts toward the bonus">
				<TrophyIcon
					aria-hidden="true"
					className="size-5 text-muted-foreground"
					strokeWidth={1.8}
				/>
				<span className="sr-only">Counts toward the bonus</span>
			</span>
		);
	}
	return (
		<span className="flex w-20 shrink-0 flex-col items-end gap-1 text-right @md:w-28">
			<TrophyIcon
				aria-hidden="true"
				className="size-5 text-muted-foreground"
				strokeWidth={1.8}
			/>
			<span className="text-muted-foreground text-xs leading-4">
				Counts toward the bonus
			</span>
		</span>
	);
}

/**
 * A step's reward on its row: the first tile (40 px in a narrow card,
 * 44 px in a wide one) and its words under it, "+2" for more. Never hidden: a step
 * that pays nothing itself says it counts toward the bonus (#1329).
 */
export function StepReward({
	rewards,
	paid,
	bonus,
	bonusOnly,
}: {
	rewards: RewardView[];
	paid: boolean;
	/** The campaign has a bonus. */
	bonus: boolean;
	/** No step of the campaign has a reward of its own. */
	bonusOnly: boolean;
}) {
	const [first] = rewards;
	if (!first) {
		return bonus ? <TowardBonus every={bonusOnly} /> : null;
	}
	const more = rewards.length - 1;
	return (
		<span className="flex w-20 shrink-0 flex-col items-end gap-1 text-right @md:w-28">
			<span className="relative inline-flex">
				<span className="@md:hidden">
					<LaterRewardTile reward={first} size={40} tooltip={false} />
				</span>
				<span className="hidden @md:inline-flex">
					<LaterRewardTile reward={first} size={44} tooltip={false} />
				</span>
				{paid ? <Paid /> : null}
			</span>
			<span className="line-clamp-2 text-xs leading-4">
				<RewardAmount reward={first} />
				{more > 0 ? (
					<span className="text-muted-foreground"> +{more}</span>
				) : null}
			</span>
		</span>
	);
}

/** Every reward of a step, large, with its words: the preview's list. */
export function RewardWords({ rewards }: { rewards: RewardView[] }) {
	if (rewards.length === 0) {
		return null;
	}
	return (
		<ul className="space-y-2">
			{rewards.map((r) => (
				<li
					className="flex items-center gap-3"
					key={`${r.itemId}:${r.quantity}`}
				>
					<LaterRewardTile reward={r} size={56} />
					<span className="font-medium">
						<RewardAmount reward={r} />
					</span>
				</li>
			))}
		</ul>
	);
}

/** Titan Plus as a tile like the item tiles. Its words stand under it. */
export function PlusTile() {
	return (
		<span
			aria-hidden="true"
			className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-tint"
		>
			<PlusCrest size={28} tier="gold" />
		</span>
	);
}

/** The bonus marker: a trophy in the colour of the bonus reward's quality. */
export function TrophyMark({
	quality,
	earned,
}: {
	quality: string | null;
	earned: boolean;
}) {
	const colour = quality ? qualityColor(quality) : "var(--brand)";
	const tint = `color-mix(in srgb, ${colour} 20%, transparent)`;
	// The raw colour is for the fill: gold on a pale gold tint cannot be seen.
	const ink = quality ? qualityTextColor(quality) : "var(--brand-text)";
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex size-7 shrink-0 items-center justify-center rounded-full",
				earned && "bg-success text-background"
			)}
			style={earned ? undefined : { backgroundColor: tint, color: ink }}
		>
			<TrophyIcon className="size-4" />
		</span>
	);
}
