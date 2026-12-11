"use client";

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

import { StreakFire } from "./streak-fire";
import { STREAK_TIERS, streakTier } from "./streak-tiers";

// The tiers dialog opens on a tap of the streak chip (streak-fire.tsx), so it
// is a chunk of its own: the profile's first load carries no dialog code.

export type StreakAuthor = Pick<AuthorSummary, "avatar" | "name" | "plus">;

/** The tiers, each with its fire at every height (vephius' streak showcase). */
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
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Streak fire</DialogTitle>
					<DialogDescription>
						Play on titan.tf servers on days in a row and the fire behind your
						avatar changes colour and grows.
					</DialogDescription>
				</DialogHeader>
				<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
					{STREAK_TIERS.filter((tier) => tier.id !== "none").map((tier) => {
						const here = tier.id === current?.id;
						return (
							<li
								className={cn(
									"rounded-2xl px-3 pt-8 pb-3 text-center",
									here ? "bg-muted" : "bg-muted/40",
									tier.to === null && "col-span-2 sm:col-span-3"
								)}
								data-streak-tier={tier.id}
								key={tier.id}
							>
								<div className="flex items-end justify-center gap-4">
									{tier.samples.map((sample) => (
										<StreakFire days={sample} key={sample}>
											<AuthorAvatar author={author} className="size-9" />
										</StreakFire>
									))}
								</div>
								<p className="mt-3 text-sm font-bold">{tier.label}</p>
								{here ? (
									<p className="streak-chip mx-auto mt-1 w-fit rounded-full px-2 text-xs font-bold">
										You are here
									</p>
								) : null}
							</li>
						);
					})}
				</ul>
			</DialogContent>
		</Dialog>
	);
}
