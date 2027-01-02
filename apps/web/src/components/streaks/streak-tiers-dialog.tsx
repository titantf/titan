"use client";

import { type Level, levelsAt } from "@hype/contracts/steps";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";

import { AuthorAvatar } from "@/components/social/author";
import type { AuthorSummary } from "@/components/social/types";
import { Timeline } from "@/components/steps/timeline";
import {
	STREAK_TIERS,
	streakIntensity,
	streakLabel,
	streakTier,
} from "@/components/streaks/streak-tiers";

import { StreakFire } from "./streak-fire";

// The tiers dialog opens on a tap of the streak chip (streak-fire.tsx), so it
// is a chunk of its own: the profile's first load carries no dialog code.

export type StreakAuthor = Pick<AuthorSummary, "avatar" | "name" | "plus">;

/** The tiers with a fire. Each burns at its highest here. */
const FIRES = STREAK_TIERS.filter(({ id }) => id !== "none");
const MAX_FIRE = 1001;

/** What the next day of play does, under the player's own streak line. */
function nextStep(days: number): string {
	const tier = streakTier(days);
	if (!tier) {
		return "Play on 2 days in a row to light the first fire.";
	}
	if (tier.to === null) {
		return "The top tier. Keep playing every day to keep it lit.";
	}
	const next = STREAK_TIERS.find((t) => t.from === (tier.to ?? 0) + 1);
	const left = (tier.to ?? 0) + 1 - Math.floor(days);
	return `${left} more ${left === 1 ? "day" : "days"} in a row for the ${next?.id ?? "next"} fire.`;
}

/** The tiers on one timeline, each with its fire (vephius' streak showcase). */
export function StreakTiersDialog({
	open,
	onOpenChange,
	days,
	author,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	days: number;
	author: StreakAuthor;
}) {
	const current = streakTier(days);
	const { levels } = levelsAt(
		FIRES.map(({ from }) => from),
		days
	);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Streak fire</DialogTitle>
					<DialogDescription>
						Each day you play on titan.tf servers adds a day, and the fire
						behind your avatar changes colour and grows. A missed day takes one
						day off, not the whole streak.
					</DialogDescription>
				</DialogHeader>
				<div
					className={cn(
						"flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5",
						// Room above the avatar for its fire, as on the timeline.
						streakIntensity(days) !== "none" && "pt-8"
					)}
				>
					<StreakFire days={days}>
						<AuthorAvatar author={author} className="size-9" />
					</StreakFire>
					<div className="min-w-0 text-sm">
						<p className="truncate font-bold">
							{author.name}: {current ? streakLabel(days) : "no streak yet"}
						</p>
						<p className="text-muted-foreground text-xs">{nextStep(days)}</p>
					</div>
				</div>
				<Timeline
					className="pt-8 [--tl-min:4.75rem]"
					label="Streak tiers"
					noun="Tier"
					stops={FIRES.map((tier, i) => ({
						...(levels[i] as Level),
						art: (
							<StreakFire className="isolate" days={tier.to ?? MAX_FIRE}>
								<AuthorAvatar author={author} className="size-8" />
							</StreakFire>
						),
						id: tier.id,
						under: (
							<div data-streak-tier={tier.id}>
								<p className="font-bold">{tier.label}</p>
								{tier.id === current?.id ? (
									<p className="streak-chip mx-auto mt-1 w-fit rounded-full px-2 font-bold">
										You are here
									</p>
								) : null}
							</div>
						),
					}))}
				/>
			</DialogContent>
		</Dialog>
	);
}
