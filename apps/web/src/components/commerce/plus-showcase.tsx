"use client";

// What the plus page shows off: the community goal, the perk grid by rarity
// and the top subscribers.
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Progress } from "@hype/ui/components/progress";
import { TrophyIcon } from "lucide-react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CardArt } from "@/components/site/card-art";
import { PlayerLink } from "@/components/social/profile-hover";
import { smallAvatar } from "@/lib/avatar";
import { nameColorStyle } from "@/lib/name-color";
import { formatUsd, goalSummary } from "./format";
import type { Perk } from "./plus-perks";
import type { PlusPage } from "./types";

/** Rarity shows as the colour of the plate the perk's art stands on. */
const RARITY_PLATE: Record<Perk["rarity"], string> = {
	epic: "bg-violet-500/20",
	legendary: "bg-amber-400/25",
	mythic: "bg-fuchsia-500/20",
	rare: "bg-sky-500/20",
};

export function GoalCard({ goal }: { goal: PlusPage["goal"] }) {
	const { others, percent, raised, target } = goalSummary(goal);
	return (
		<Card className="h-fit" size="sm">
			<CardHeader>
				<CardTitle>Monthly goal</CardTitle>
				<CardDescription>Keeps the servers running.</CardDescription>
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
						Also raised this month: {others}
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}

export function PerkGrid({ perks }: { perks: Perk[] }) {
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
						{p.command ? (
							<p className="mt-1.5 font-mono text-xs">{p.command}</p>
						) : null}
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
		<div className="divide-y rounded-lg border">
			{rows.map((r) => (
				<PlayerLink
					className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50"
					key={r.userId}
					steamId={r.steamId}
				>
					<span className="w-6 text-center font-mono text-muted-foreground text-sm">
						{r.rank <= 3 ? <TrophyIcon className="mx-auto size-4" /> : r.rank}
					</span>
					<Avatar className="size-8">
						<AvatarImage alt="" src={smallAvatar(r.avatar)} />
						<ClassAvatarFallback seed={r.name} />
					</Avatar>
					<span
						className="flex-1 truncate font-medium text-sm"
						style={nameColorStyle(r.nameColor)}
					>
						{r.name}
					</span>
					<span className="font-mono text-sm tabular-nums">
						{formatUsd(r.totalCents)}
					</span>
				</PlayerLink>
			))}
		</div>
	);
}
