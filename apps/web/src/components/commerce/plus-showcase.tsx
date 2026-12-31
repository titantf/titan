"use client";

// What the plus page shows off: the community goal, the perk grid by rarity
// and the top subscribers.
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Progress } from "@hype/ui/components/progress";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, PlayIcon, TrophyIcon } from "lucide-react";
import Link from "next/link";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { CardArt } from "@/components/site/card-art";
import { PlayerLink } from "@/components/social/profile-hover";
import { nameColorStyle } from "@/lib/name-color";
import { TAP_AREA } from "@/lib/tap-area";
import { formatUsd, goalSummary } from "./format";
import { perkControl } from "./perk-control";
import type { Perk } from "./plus-perks";
import type { MonthlyGoal, PlusPage } from "./types";

/** Rarity shows as the colour of the plate the perk's art stands on. */
const RARITY_PLATE: Record<Perk["rarity"], string> = {
	epic: "bg-violet-500/20",
	legendary: "bg-amber-400/25",
	mythic: "bg-fuchsia-500/20",
	rare: "bg-sky-500/20",
};

/** A small link or button in a perk's card, finger-sized on a phone. */
const PERK_LINK = cn(
	TAP_AREA,
	"inline-flex items-center gap-1 rounded-md font-medium text-primary text-xs hover:underline"
);

/** Only with a real monthly server cost: the page hides it otherwise (#954). */
export function GoalCard({ goal }: { goal: MonthlyGoal }) {
	const { others, percent, raised, target } = goalSummary(goal);
	return (
		<Card className="h-fit" size="sm">
			<CardHeader>
				<CardTitle>Monthly goal</CardTitle>
				<CardDescription>
					All payments and donations this month vs what the game servers cost.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-2">
				<Progress aria-label="Monthly goal progress" value={percent} />
				<p className="text-sm tabular-nums" data-testid="plus-goal">
					{raised}{" "}
					<span className="text-muted-foreground">
						of {target} ({percent}%)
					</span>
				</p>
				{others ? (
					<p className="text-muted-foreground text-xs">
						Also raised (not yet converted): {others}
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}

/** To the page where a perk is made, for a perk that has one. */
function PerkPageLink({ title }: { title: string }) {
	const control = perkControl(title);
	return control?.card === "page" ? (
		<Link className={PERK_LINK} href={control.href}>
			Start designing
			<ArrowRightIcon aria-hidden className="size-3" />
		</Link>
	) : null;
}

export function PerkGrid({
	onTry,
	perks,
	tryable,
}: {
	/** Show this perk in the "Try it" stage. */
	onTry?: (title: string) => void;
	perks: Perk[];
	/** Titles that have a preview. */
	tryable?: ReadonlySet<string>;
}) {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{perks.map((p) => (
				<div
					className="group flex items-start gap-3 rounded-lg bg-tint p-3"
					key={p.title}
				>
					<CardArt className={RARITY_PLATE[p.rarity]} size="sm" src={p.art} />
					<div className="min-w-0">
						<p className="font-medium text-sm">{p.title}</p>
						<p className="mt-1 text-muted-foreground text-xs">
							{p.description}
						</p>
						<div className="mt-1.5 flex flex-wrap items-center gap-2">
							{p.command ? (
								<span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-xs">
									{p.command}
								</span>
							) : null}
							{onTry && tryable?.has(p.title) ? (
								<button
									className={PERK_LINK}
									onClick={() => onTry(p.title)}
									type="button"
								>
									<PlayIcon aria-hidden className="size-3" />
									Try it
								</button>
							) : null}
							<PerkPageLink title={p.title} />
						</div>
					</div>
				</div>
			))}
		</div>
	);
}

export function TopSubscribers({ rows }: { rows: PlusPage["topSubscribers"] }) {
	if (rows.length === 0) {
		return <p className="text-muted-foreground text-sm">No subscribers yet.</p>;
	}
	return (
		<div className="rounded-lg bg-tint">
			{rows.map((r) => (
				<PlayerLink
					className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50"
					key={r.userId}
					steamId={r.steamId}
				>
					<span className="w-6 text-center text-muted-foreground text-sm tabular-nums">
						{r.rank <= 3 ? <TrophyIcon className="mx-auto size-4" /> : r.rank}
					</span>
					<PlayerPicture className="size-8" player={r} />
					<span className="flex min-w-0 flex-1 items-center gap-2">
						<span
							className="truncate font-medium text-sm"
							style={nameColorStyle(r.nameColor)}
						>
							{r.name}
						</span>
						<PlayerLevel steamId={r.steamId} />
					</span>
					<span className="text-sm tabular-nums">
						{formatUsd(r.totalCents)}
					</span>
				</PlayerLink>
			))}
		</div>
	);
}
