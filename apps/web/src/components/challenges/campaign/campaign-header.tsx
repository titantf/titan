"use client";

import { Button } from "@hype/ui/components/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ClockIcon, TrophyIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { LockBadge } from "@/components/contract-lock/lock-art";
import { LockOpening } from "@/components/contract-lock/lock-opening";
import { LockPanel } from "@/components/contract-lock/lock-panel";
import { useJustUnlocked } from "@/components/contract-lock/use-just-unlocked";
import { LocalTime } from "@/components/contracts-hub/hub-clock";
import { CurrencyText } from "@/components/core/currency-amount";
import { TotalMark } from "@/components/steps/step-marker";
import { Stepper } from "@/components/steps/stepper";

import { startsAt, waitsForEvent } from "../hub-search";
import { formatDateTime } from "../utils";
import { artOf, CampaignArt } from "./campaign-art";
import { useCampaignLock } from "./campaign-lock-line";
import {
	bonusEarned,
	type Campaign,
	endedEarly,
	endWords,
	hasBonus,
	leftWords,
	segmentsOf,
	unlockPrice,
} from "./campaign-model";
import { LaterRewardTile, LaterUserChip } from "./later-pictures";
import { STEP_INNER, STEP_MARK, STEP_ROW } from "./step-grid";
import { UnlockBar } from "./unlock-bar";

/* It waits for the server list anyway, so its code comes after the page's. */
const CampaignChallenge = dynamic(
	() => import("./campaign-challenge").then((m) => m.CampaignChallenge),
	{ ssr: false }
);

/** A campaign has one colour everywhere: the brand's. */
const ACCENT = { "--kind": "var(--brand)" } as CSSProperties;

/** When it ends, with the date in the viewer's time in a tooltip. */
function When({ at, words }: { at: string; words: ReactNode }) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span className="inline-flex items-center gap-1 text-muted-foreground text-sm" />
				}
			>
				<ClockIcon aria-hidden="true" className="size-3.5" />
				<span>{words}</span>
			</TooltipTrigger>
			<TooltipContent>{formatDateTime(at)}</TooltipContent>
		</Tooltip>
	);
}

/** When it ends, or that it is over when it has no date to tell. */
function End({ nowMs, set }: { nowMs: number; set: Campaign["set"] }) {
	if (endedEarly(set, nowMs)) {
		return (
			<span className="inline-flex items-center gap-1 text-muted-foreground text-sm">
				<ClockIcon aria-hidden="true" className="size-3.5" />
				Ended
			</span>
		);
	}
	return set.expiresAt ? (
		<When at={set.expiresAt} words={endWords(set.expiresAt, nowMs)} />
	) : null;
}

/**
 * "3 of 8 steps", what is left and the bonus in one line, and the bar on its
 * own line under them, as wide as the bars of the steps (#5267).
 */
function Glance({ campaign }: { campaign: Campaign }) {
	const total = campaign.steps.length;
	const bonus = hasBonus(campaign);
	const earned = bonusEarned(campaign);
	const [first] = campaign.set.rewards;
	// Nothing to count yet: only how long it is and what it pays.
	const idle = campaign.locked && campaign.done === 0;
	return (
		<div className={STEP_ROW}>
			<div className={cn(STEP_MARK, "pt-0.5")}>
				<TotalMark done={campaign.done === total} />
			</div>
			<div className={cn("min-w-0 flex-1 space-y-2", STEP_INNER)}>
				<div className="flex min-h-8 items-center gap-3">
					<div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
						<p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 font-display">
							<span className="font-semibold text-3xl tabular-nums leading-none">
								{idle ? total : campaign.done}
							</span>
							<span className="text-muted-foreground text-sm">
								{idle ? null : `of ${total} `}
								{total === 1 ? "step" : "steps"}
							</span>
							{campaign.ordered ? null : (
								<span className="ml-1 whitespace-nowrap rounded-full bg-tint px-2 py-0.5 font-sans text-muted-foreground text-xs">
									Any order
								</span>
							)}
						</p>
						{idle ? null : (
							<span
								className={
									earned && bonus
										? "font-medium text-sm text-success"
										: "text-muted-foreground text-sm"
								}
							>
								{leftWords(campaign)}
							</span>
						)}
					</div>
					{bonus && first ? (
						<span className="relative inline-flex shrink-0">
							<LaterRewardTile amount reward={first} size={32} />
							{earned ? (
								<span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-success text-background">
									<CheckIcon className="size-3" strokeWidth={3} />
									<span className="sr-only">Bonus earned</span>
								</span>
							) : null}
						</span>
					) : null}
				</div>
				{idle ? null : (
					<Stepper
						label={`${campaign.done} of ${total} steps done`}
						segments={segmentsOf(campaign)}
					/>
				)}
			</div>
		</div>
	);
}

/** What opens a locked campaign: a price to pay here, or its requirements. */
function Lock({ nowMs, set }: { nowMs: number; set: Campaign["set"] }) {
	const steps = useCampaignLock(set, nowMs);
	const price = unlockPrice(set);
	const start = startsAt(set);
	if (price !== null) {
		return <UnlockBar nowMs={nowMs} price={price} set={set} />;
	}
	return (
		<LockPanel
			note={start ? <LocalTime date={start} nowMs={nowMs} /> : null}
			steps={steps}
		/>
	);
}

/**
 * The open campaign's head: its art with the group and name on it, its
 * description, when it ends, who hosts it, its leaderboard, what unlocks it,
 * its progress at a glance and a server for its next step.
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
	const { category, locked, set } = campaign;
	const art = artOf(category, set);
	const [opening, stopOpening] = useJustUnlocked(set.id, {
		locked,
		open: !(locked || set.expired),
	});
	return (
		<header className="space-y-4" style={ACCENT}>
			<div className="relative overflow-hidden rounded-xl">
				<CampaignArt
					className={cn(
						"aspect-[3/2] w-full sm:aspect-[16/7] lg:@md:aspect-[16/5]",
						locked && "brightness-75 saturate-[.35]"
					)}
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
				</div>
				{locked ? (
					<LockBadge className="absolute top-3 right-3 lg:top-4 lg:right-4" />
				) : null}
				{opening ? (
					<LockOpening className="bg-black/60" onDone={stopOpening} />
				) : null}
			</div>
			{/* Under the picture and in full: it holds the campaign's rules and reward. */}
			{set.description ? (
				<p className="wrap-anywhere max-w-prose whitespace-pre-line text-muted-foreground text-sm">
					<CurrencyText>{set.description}</CurrencyText>
				</p>
			) : null}
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<End nowMs={nowMs} set={set} />
				{/* The lock panel leads there while the campaign waits for it. */}
				{set.event && !waitsForEvent(set) ? (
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
				{set.host ? (
					<span className="inline-flex min-w-0 items-center gap-2">
						<span className="shrink-0 text-muted-foreground text-xs">
							Hosted by
						</span>
						<LaterUserChip user={set.host} />
					</span>
				) : null}
				<Button
					className="ml-auto"
					onClick={onLeaderboard}
					size="sm"
					variant="outline"
				>
					<TrophyIcon aria-hidden="true" />
					Leaderboard
				</Button>
			</div>
			{locked ? <Lock nowMs={nowMs} set={set} /> : null}
			{campaign.steps.length > 0 ? <Glance campaign={campaign} /> : null}
			<CampaignChallenge campaign={campaign} />
		</header>
	);
}
