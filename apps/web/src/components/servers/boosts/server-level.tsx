"use client";

import {
	SERVER_BOOST_LEVELS,
	type ServerBoostLevel,
	type ServerBoostMode,
	serverBoostPerks,
} from "@hype/contracts/server-boosts-rules";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";

import {
	boostCount,
	LEVELS_TEXT,
	levelFills,
	levelLabel,
	nextLevelText,
} from "./boosts-model";

/** What each level adds on a server of `mode`, with the level it has marked. */
export function LevelLadder({
	className,
	level,
	mode,
}: {
	className?: string;
	level: ServerBoostLevel;
	mode: ServerBoostMode;
}) {
	return (
		<ol className={cn("grid gap-2", className)}>
			{SERVER_BOOST_LEVELS.map((step) => {
				const current = step.level === level;
				return (
					<li
						aria-current={current ? "step" : undefined}
						className={cn(
							"space-y-2 rounded-xl p-3 text-sm",
							current ? "bg-brand/20" : "bg-tint"
						)}
						key={step.level}
					>
						<div className="flex min-h-5 items-center gap-2">
							<span className="font-semibold">{levelLabel(step.level)}</span>
							<span
								className={cn("text-xs", !current && "text-muted-foreground")}
							>
								{boostCount(step.boosts)}
							</span>
							{current ? <Badge className="ml-auto">Now</Badge> : null}
						</div>
						<ul
							className={cn(
								"list-disc space-y-1 pl-4",
								!current && "text-muted-foreground"
							)}
						>
							{serverBoostPerks(step.level, mode).map((perk) => (
								<li key={perk}>{perk}</li>
							))}
						</ul>
					</li>
				);
			})}
		</ol>
	);
}

/**
 * The level of one server (#6311): how far it is, the boosts missing for the
 * next one, and what each level gives. That list opens from a button (a drawer
 * on phones); with `wide` it is on the page itself where there is room.
 */
export function ServerLevel({
	boosts,
	level,
	mode,
	wide = false,
}: {
	/** Boosts that count now, 0 without any. */
	boosts: number;
	level: ServerBoostLevel;
	mode: ServerBoostMode;
	wide?: boolean;
}) {
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<div className="min-w-0">
					<p className="font-semibold">{levelLabel(level)}</p>
					<p className="text-muted-foreground text-sm">
						{nextLevelText(boosts)}
					</p>
				</div>
				<Dialog>
					<DialogTrigger
						render={
							<Button
								className={cn("pointer-coarse:min-h-11", wide && "md:hidden")}
								size="sm"
								variant="outline"
							/>
						}
					>
						What each level gives
					</DialogTrigger>
					<DialogContent className="sm:max-w-lg">
						<DialogHeader>
							<DialogTitle>Server levels</DialogTitle>
							<DialogDescription>{LEVELS_TEXT}</DialogDescription>
						</DialogHeader>
						<LevelLadder level={level} mode={mode} />
					</DialogContent>
				</Dialog>
			</div>
			{/* One part per level. The words above say the same. */}
			<div aria-hidden="true" className="flex gap-1">
				{levelFills(boosts).map(({ level: part, pct }) => (
					<span
						className="h-1.5 flex-1 overflow-hidden rounded-full bg-tint-strong"
						key={part}
					>
						<span
							className="block h-full rounded-full bg-brand"
							style={{ width: `${pct}%` }}
						/>
					</span>
				))}
			</div>
			{wide ? (
				<LevelLadder
					className="max-md:hidden md:grid-cols-3"
					level={level}
					mode={mode}
				/>
			) : null}
		</div>
	);
}
