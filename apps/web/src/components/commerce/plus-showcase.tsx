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
import { cn } from "@hype/ui/lib/utils";
import { TrophyIcon } from "lucide-react";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";
import { nameColorStyle } from "@/lib/name-color";
import { formatUsd, goalSummary } from "./format";
import type { Perk } from "./plus-perks";
import type { PlusPage } from "./types";

const RARITY_BORDER: Record<Perk["rarity"], string> = {
	epic: "border-l-violet-500",
	legendary: "border-l-amber-400",
	mythic: "border-l-fuchsia-500",
	rare: "border-l-sky-500",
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
					className={cn(
						"rounded-lg border border-l-4 p-3",
						RARITY_BORDER[p.rarity]
					)}
					key={p.title}
				>
					<p className="text-sm font-medium">{p.title}</p>
					<p className="text-muted-foreground mt-1 text-xs">{p.description}</p>
					{p.command ? (
						<p className="mt-1.5 font-mono text-xs">{p.command}</p>
					) : null}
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
				<Link
					className="hover:bg-muted/50 flex items-center gap-3 px-3 py-2"
					href={`/u/${r.steamId}` as never}
					key={r.userId}
					prefetch={false}
				>
					<span className="text-muted-foreground w-6 text-center font-mono text-sm">
						{r.rank <= 3 ? <TrophyIcon className="mx-auto size-4" /> : r.rank}
					</span>
					<Avatar className="size-8">
						<AvatarImage alt="" src={smallAvatar(r.avatar)} />
						<ClassAvatarFallback seed={r.name} />
					</Avatar>
					<span
						className="flex-1 truncate text-sm font-medium"
						style={nameColorStyle(r.nameColor)}
					>
						{r.name}
					</span>
					<span className="font-mono text-sm tabular-nums">
						{formatUsd(r.totalCents)}
					</span>
				</Link>
			))}
		</div>
	);
}
