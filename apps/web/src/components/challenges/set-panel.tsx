"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { Progress } from "@hype/ui/components/progress";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	ChevronDownIcon,
	ClockIcon,
	LockIcon,
	PinIcon,
	TrophyIcon,
} from "lucide-react";
import { Num } from "@/components/core/num";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";

import { RewardList } from "./reward-tile";
import type { HubChallenge, HubSet, SetBucket } from "./types";
import { UserChip } from "./user-chip";
import { formatDateTime } from "./utils";

export interface SetActions {
	onAccept: (set: HubSet) => void;
	onDisable: (set: HubSet) => void;
	onLeaderboard: (type: "challenge" | "set", id: string) => void;
	pendingSetId: string | null;
}

function ExpiryNote({ expiresAt }: { expiresAt: string | null }) {
	if (!expiresAt) {
		return null;
	}
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span className="inline-flex items-center gap-1 text-amber-600 text-xs dark:text-amber-400" />
				}
			>
				<ClockIcon className="size-3" />
				Expires <RelativeTime date={expiresAt} />
			</TooltipTrigger>
			<TooltipContent>{formatDateTime(expiresAt)}</TooltipContent>
		</Tooltip>
	);
}

function ChallengeRow({
	challenge,
	mine,
	onLeaderboard,
}: {
	challenge: HubChallenge;
	mine: boolean;
	onLeaderboard: SetActions["onLeaderboard"];
}) {
	if (challenge.locked) {
		return (
			<li className="rounded-md border border-dashed px-3 py-2.5">
				<p className="font-medium font-mono text-sm">???</p>
				<p className="text-muted-foreground text-xs">
					{challenge.unlockAt ? (
						<>
							Unlocks <RelativeTime date={challenge.unlockAt} />
						</>
					) : (
						"No unlock date"
					)}
				</p>
			</li>
		);
	}
	const points = challenge.points ?? 0;
	const progress = mine ? challenge.progress : 0;
	const done = mine && points > 0 && progress >= points;
	const pct = points > 0 ? Math.min(100, (progress / points) * 100) : 0;
	return (
		<li
			className={cn(
				"rounded-md border px-3 py-2.5",
				done && "border-emerald-500/30 bg-emerald-500/5"
			)}
		>
			<Collapsible>
				<CollapsibleTrigger className="flex w-full items-start gap-3 text-left">
					<div className="min-w-0 flex-1">
						<p className="flex items-center gap-1.5 font-medium text-sm">
							{done ? (
								<CheckIcon className="size-3.5 text-emerald-500" />
							) : null}
							{challenge.pinned && mine ? (
								<PinIcon className="size-3.5 text-muted-foreground" />
							) : null}
							{challenge.name}
						</p>
						<p className="whitespace-pre-line text-muted-foreground text-xs">
							{challenge.description || "No description."}
						</p>
					</div>
					<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
						<Num value={progress} />/<Num value={points} />
					</span>
				</CollapsibleTrigger>
				{mine && !done ? (
					<Progress
						aria-label="Challenge progress"
						className="mt-2 max-w-xs"
						value={pct}
					/>
				) : null}
				<CollapsibleContent className="space-y-2 pt-3">
					<p className="text-muted-foreground text-xs">
						{done
							? "You received these rewards from completing this challenge:"
							: "Upon the completion of this challenge, you will receive these rewards:"}
					</p>
					<RewardList rewards={challenge.rewards} />
					<Button
						onClick={() => onLeaderboard("challenge", challenge.id)}
						size="xs"
						variant="ghost"
					>
						<TrophyIcon /> Leaderboard
					</Button>
				</CollapsibleContent>
			</Collapsible>
		</li>
	);
}

function ActionButton({
	bucket,
	set,
	actions,
}: {
	actions: SetActions;
	bucket: SetBucket;
	set: HubSet;
}) {
	const pending = actions.pendingSetId === set.id;
	if (bucket === "available" && set.lockedBy.length === 0) {
		return (
			<Button
				className="w-full"
				disabled={pending}
				onClick={() => actions.onAccept(set)}
			>
				<CheckIcon /> Accept challenge
			</Button>
		);
	}
	if (bucket === "active") {
		return (
			<Button
				className="w-full"
				disabled={pending}
				onClick={() => actions.onDisable(set)}
				variant="destructive"
			>
				Disable challenge
			</Button>
		);
	}
	if (bucket === "disabled") {
		return (
			<Button
				className="w-full"
				disabled={pending}
				onClick={() => actions.onAccept(set)}
				variant="secondary"
			>
				Reaccept challenge
			</Button>
		);
	}
	return null;
}

/** One challenge set (pack) with its challenges, bonus rewards and action. */
export function SetPanel({
	set,
	bucket,
	actions,
	words = [],
}: {
	actions: SetActions;
	bucket: SetBucket;
	set: HubSet;
	/** Searched words to mark in the set name. */
	words?: readonly string[];
}) {
	const mine = bucket !== "available";
	const challenges = mine
		? set.challenges.filter((c) => c.owned)
		: set.challenges;
	const bonus = mine ? set.bonusMine : set.bonusAvailable;
	const locked = bucket === "available" && set.lockedBy.length > 0;
	const showExpiry = bucket !== "completed";
	return (
		<Collapsible
			className={cn(
				"rounded-lg border bg-card",
				locked && "bg-muted/40 text-muted-foreground"
			)}
		>
			<CollapsibleTrigger className="group flex w-full items-start gap-3 p-4 text-left">
				<div className="min-w-0 flex-1 space-y-1">
					<p className="flex items-center gap-2 font-semibold text-sm">
						<Highlight text={set.name} words={words} />
						{set.hasCode ? <Badge variant="outline">Event</Badge> : null}
					</p>
					<p className="text-muted-foreground text-xs">
						{set.description || "No description."}
					</p>
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs">
						{showExpiry ? <ExpiryNote expiresAt={set.expiresAt} /> : null}
						{set.host ? <UserChip prefix="Hosted by" user={set.host} /> : null}
					</div>
					{bucket === "active" || bucket === "disabled" ? (
						<Progress
							aria-label="Set progress"
							className="max-w-sm pt-1"
							value={set.progressPercent}
						/>
					) : null}
				</div>
				{locked ? (
					<Tooltip>
						<TooltipTrigger render={<span className="pt-0.5" />}>
							<LockIcon className="size-4" />
						</TooltipTrigger>
						<TooltipContent className="block">
							<p className="font-medium">
								You need to complete these challenge sets to unlock
							</p>
							<ul className="list-disc pl-4">
								{set.lockedBy.map((name) => (
									<li key={name}>{name}</li>
								))}
							</ul>
						</TooltipContent>
					</Tooltip>
				) : null}
				<ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
			</CollapsibleTrigger>
			<CollapsibleContent className="space-y-3 border-t p-4">
				{challenges.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						There are either no challenges available, or none of them has
						unlocked yet.
					</p>
				) : (
					<>
						{bonus ? (
							<div className="space-y-2 rounded-md border border-dashed p-3">
								<RewardList rewards={set.rewards} />
								<div className="flex items-center justify-between text-xs">
									<span className="text-muted-foreground">
										Complete <strong>{bonus.label} challenges</strong> to earn
										bonus rewards
									</span>
									<span className="font-mono tabular-nums">
										{bonus.completed}/{bonus.target}
									</span>
								</div>
							</div>
						) : null}
						<ul className="space-y-2">
							{challenges.map((c) => (
								<ChallengeRow
									challenge={c}
									key={c.id}
									mine={mine}
									onLeaderboard={actions.onLeaderboard}
								/>
							))}
						</ul>
						<ActionButton actions={actions} bucket={bucket} set={set} />
					</>
				)}
			</CollapsibleContent>
		</Collapsible>
	);
}
