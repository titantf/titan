"use client";

import { Button } from "@hype/ui/components/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { CheckIcon, ClockIcon, LockIcon, TrophyIcon } from "lucide-react";
import Link from "next/link";

import { stepsLeft } from "@/components/steps/step-model";

import { RewardTile } from "../reward-tile";
import { UserChip } from "../user-chip";
import { formatDateTime } from "../utils";
import { artOf, CampaignArt } from "./campaign-art";
import {
	bonusEarned,
	type Campaign,
	hasBonus,
	segmentsOf,
	timeLeft,
	waitWords,
} from "./campaign-model";
import { SegmentBar } from "./segment-bar";

/** "Ends in 9 d" (the date in a tooltip), or "Ended" once past. */
function Expiry({ at, nowMs }: { at: string; nowMs: number }) {
	const left = timeLeft(at, nowMs);
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span className="inline-flex items-center gap-1 text-muted-foreground text-sm" />
				}
			>
				<ClockIcon aria-hidden="true" className="size-3.5" />
				{left ? `Ends in ${left}` : "Ended"}
			</TooltipTrigger>
			<TooltipContent>{formatDateTime(at)}</TooltipContent>
		</Tooltip>
	);
}

/** "3 of 8 steps", the bar with the bonus at its end, and what is left. */
function Glance({ campaign }: { campaign: Campaign }) {
	const total = campaign.steps.length;
	const bonus = hasBonus(campaign);
	const earned = bonusEarned(campaign);
	const [first] = campaign.set.rewards;
	const target = bonus ? campaign.bonusTarget : total;
	const left = stepsLeft(campaign.done, target);
	let words = left ?? "All steps done";
	if (bonus && earned) {
		words = "Bonus earned";
	}
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
			<p className="flex items-baseline gap-1.5 font-display">
				<span className="font-semibold text-3xl tabular-nums leading-none">
					{campaign.done}
				</span>
				<span className="text-muted-foreground text-sm">
					of {total} {total === 1 ? "step" : "steps"}
				</span>
				{campaign.ordered ? null : (
					<span className="ml-1 rounded-full bg-tint px-2 py-0.5 font-sans text-muted-foreground text-xs">
						Any order
					</span>
				)}
			</p>
			<div className="flex min-w-48 flex-1 items-center gap-3">
				<SegmentBar
					className="flex-1"
					label={`${campaign.done} of ${total} steps done`}
					segments={segmentsOf(campaign)}
				/>
				{bonus && first ? (
					<span className="relative inline-flex shrink-0">
						<RewardTile amount reward={first} size={32} tint />
						{earned ? (
							<span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-success text-white">
								<CheckIcon className="size-3" strokeWidth={3} />
								<span className="sr-only">Bonus earned</span>
							</span>
						) : null}
					</span>
				) : null}
				<span
					className={
						earned && bonus
							? "shrink-0 font-medium text-sm text-success"
							: "shrink-0 text-muted-foreground text-sm"
					}
				>
					{words}
				</span>
			</div>
		</div>
	);
}

/**
 * The open campaign's head: its art with the group, name and line on it,
 * when it ends, who hosts it, its leaderboard, and its progress at a glance.
 */
export function CampaignHeader({
	campaign,
	nowMs,
	onLeaderboard,
}: {
	campaign: Campaign;
	nowMs: number;
	onLeaderboard: () => void;
}) {
	const { category, set } = campaign;
	const art = artOf(category, set);
	return (
		<header className="space-y-4">
			<div className="relative overflow-hidden rounded-xl">
				<CampaignArt
					className="aspect-[16/7] w-full lg:aspect-[16/5]"
					eager
					key={art ?? ""}
					src={art}
				/>
				<div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
				<div className="absolute inset-x-0 bottom-0 space-y-0.5 p-4 text-white lg:p-5">
					<p className="font-display font-semibold text-[11px] text-white/75 uppercase tracking-wider">
						{category.name}
					</p>
					<h2 className="font-display font-semibold text-[22px] leading-tight lg:text-[28px]">
						{set.name}
					</h2>
					{set.description ? (
						<p className="line-clamp-2 whitespace-pre-line text-sm text-white/80">
							{set.description}
						</p>
					) : null}
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				{set.expiresAt ? <Expiry at={set.expiresAt} nowMs={nowMs} /> : null}
				{set.event ? (
					<Link
						className="text-sm underline-offset-4 hover:underline"
						href={`/events/${set.event.id}`}
					>
						Go to the event
					</Link>
				) : null}
				{set.hasCode && !set.event ? (
					<span className="rounded-full bg-tint px-2 py-0.5 text-xs">
						Event
					</span>
				) : null}
				{set.host ? <UserChip prefix="Hosted by" user={set.host} /> : null}
				<Button
					className="ml-auto"
					onClick={onLeaderboard}
					size="sm"
					variant="ghost"
				>
					<TrophyIcon aria-hidden="true" />
					Leaderboard
				</Button>
			</div>
			{campaign.locked ? (
				<p className="flex items-center gap-1.5 text-destructive text-sm">
					<LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
					{waitWords(set)}
				</p>
			) : null}
			{campaign.steps.length > 0 ? <Glance campaign={campaign} /> : null}
		</header>
	);
}
