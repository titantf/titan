"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { Stepper } from "@/components/steps/stepper";

import { artOf, CampaignThumb } from "./campaign-art";
import { LaneMark } from "./campaign-list";
import { CampaignLockLine } from "./campaign-lock-line";
import {
	type Campaign,
	type Show,
	segmentsOf,
	stepsWords,
} from "./campaign-model";

/** The look of the bar at the top of the screen. */
export const BAR_LOOK =
	"rounded-b-2xl bg-card pt-[env(safe-area-inset-top)] shadow-md transition-opacity duration-150 motion-reduce:transition-none";

/**
 * Puts the bar of `BarRow` right over the bars of the steps (#5267): the card's
 * place on the page, its padding and the steps' columns (step-grid.ts).
 */
const OVER_STEPS =
	"gap-4 pr-[calc(2.75rem+var(--page-side,0rem))] pl-[calc(2rem+var(--page-side,0rem))] md:pr-7 md:pl-4 lg:pr-9 lg:pl-6";

/** A campaign in one line: its picture, its name and how far it is. */
export function BarRow({
	campaign,
	children,
	lane,
	nowMs,
}: {
	campaign: Campaign;
	/** At the end of the name's line. */
	children?: ReactNode;
	lane: Show;
	nowMs: number;
}) {
	const { category, done, locked, set, steps } = campaign;
	const total = steps.length;
	const idle = locked && done === 0;
	return (
		<span className={cn("flex h-14 items-center", OVER_STEPS)}>
			<CampaignThumb
				className="size-9"
				locked={locked}
				src={artOf(category, set)}
			/>
			<span className="block min-w-0 flex-1 space-y-1.5">
				<span className="flex items-baseline gap-3">
					<span className="min-w-0 flex-1 truncate font-display font-semibold text-sm leading-5">
						{set.name}
					</span>
					<LaneMark lane={lane} />
					{total > 0 && idle ? (
						<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
							{stepsWords(total)}
						</span>
					) : null}
					{total > 0 && !idle ? (
						<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
							{done} of {total}
							<span className="hidden lg:inline">
								{total === 1 ? " step" : " steps"}
							</span>
						</span>
					) : null}
					{children}
				</span>
				{locked ? (
					<CampaignLockLine
						// The bar has one line for it.
						className="flex-nowrap [&>:first-child]:truncate"
						nowMs={nowMs}
						set={set}
					/>
				) : (
					<Stepper segments={segmentsOf(campaign)} thin />
				)}
			</span>
		</span>
	);
}

/**
 * The compact head of a campaign (titan#1860). It lies over its card and
 * sticks to the top of the screen until the card ends, so the next campaign
 * pushes it out. It takes no room of its own, and takes no clicks. Readers
 * have the full head, so it is hidden from them. A phone has one bar for all
 * campaigns instead, which opens their list (`CampaignSwitch`).
 */
export function CampaignBar({
	campaign,
	lane,
	nowMs,
	shown,
}: {
	campaign: Campaign;
	lane: Show;
	nowMs: number;
	/** The full head has scrolled away. */
	shown: boolean;
}) {
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 z-10 max-md:hidden"
		>
			<div
				className={cn(
					"sticky top-0",
					BAR_LOOK,
					!shown && "invisible opacity-0"
				)}
				data-campaign-bar={shown ? "shown" : "hidden"}
			>
				<BarRow campaign={campaign} lane={lane} nowMs={nowMs} />
			</div>
		</div>
	);
}
