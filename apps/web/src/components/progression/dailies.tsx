"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { GemsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { AuthorAvatar } from "@/components/social/author";
import { StreakChip, StreakFire } from "@/components/streaks/streak-fire";
import {
	streakIntensity,
	streakLabel,
} from "@/components/streaks/streak-tiers";
import type { StreakAuthor } from "@/components/streaks/streak-tiers-dialog";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { Section } from "./section";
import { taskDoneToast } from "./task-toast";
import type {
	DailiesState,
	DailyClaimResponse,
	DailyTask,
	DailyTaskKey,
	WeeklyClaimResponse,
} from "./types";
import { WeeklyPlaytime } from "./weekly-playtime";

const QUERY_KEY = ["progression", "dailies"] as const;

function StreakPearls({ state }: { state: DailiesState }) {
	return (
		<div className="grid grid-cols-3 gap-2 p-3">
			{state.streak.pearls.map((p, i) => (
				<div
					className={cn(
						"flex flex-col items-center gap-1 rounded-lg bg-tint px-2 py-3",
						p.done && "bg-muted"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: day numbers repeat (7 → 1); position is the identity
					key={i}
				>
					<span className="flex size-9 items-center justify-center rounded-full border font-mono text-sm tabular-nums">
						{p.done ? <CheckIcon className="size-4" /> : p.gems}
					</span>
					<span className="text-muted-foreground text-xs">Day {p.day}</span>
				</div>
			))}
		</div>
	);
}

function TaskRow({
	task,
	streakDay,
	onClaim,
	claiming,
}: {
	task: DailyTask;
	streakDay: number;
	onClaim: (key: DailyTaskKey) => void;
	claiming: boolean;
}) {
	const title =
		task.key === "post" && task.available
			? `${task.title} (Day ${streakDay})`
			: task.title;
	let status: React.ReactNode;
	if (!task.available && task.resetsAt) {
		status =
			task.key === "post" ? (
				<RelativeTime
					date={task.resetsAt}
					prefix={`Day ${streakDay} unlocks`}
				/>
			) : (
				<RelativeTime date={task.resetsAt} prefix="Resets" />
			);
	} else {
		status = task.hint;
	}
	return (
		<li className="flex items-center gap-3 px-3 py-2.5">
			<span
				className={cn(
					"flex size-7 shrink-0 items-center justify-center rounded-full border",
					task.available ? "text-warning" : "text-success"
				)}
				title={
					task.available
						? "You have not collected this."
						: "Great! You have finished this task for today."
				}
			>
				{task.available ? (
					<CircleAlertIcon className="size-4" />
				) : (
					<CheckIcon className="size-4" />
				)}
			</span>
			<div className="min-w-0 flex-1">
				<p className="font-medium text-sm">{title}</p>
				<p className="text-muted-foreground text-xs">{status}</p>
			</div>
			{task.gems === null ? (
				<Badge variant="outline">Streak reward</Badge>
			) : (
				<Badge className="font-mono" variant="outline">
					<GemsIcon aria-hidden="true" />
					<Num value={task.gems} />
					<span className="sr-only">gems</span>
				</Badge>
			)}
			{task.available ? (
				<div className="flex shrink-0 gap-1">
					{/* Automatic tasks are collected by the action itself (posting,
					    commenting…): only manual ones have a Claim button. */}
					{task.manual ? (
						<Button
							disabled={claiming}
							onClick={() => onClaim(task.key)}
							size="xs"
						>
							Claim
						</Button>
					) : (
						<Button
							nativeButton={false}
							render={<Link href={task.href as Route} />}
							size="xs"
							variant="outline"
						>
							Go
						</Button>
					)}
				</div>
			) : null}
		</li>
	);
}

/** The viewer's play streak (from game hours), loaded with the page. */
export interface PlayStreak {
	author: StreakAuthor;
	days: number;
	steamId: string;
}

/**
 * Days played in a row on titan.tf servers: the avatar with its fire, the
 * count, and the chip that opens the streak tiers (also at 0 days).
 */
function PlayStreakRow({ streak }: { streak: PlayStreak }) {
	return (
		<div
			className={cn(
				"flex items-center gap-3 px-3 py-3",
				// Room above the avatar for its fire.
				streakIntensity(streak.days) !== "none" && "pt-8"
			)}
		>
			<StreakFire days={streak.days}>
				<AuthorAvatar author={streak.author} className="size-10" />
			</StreakFire>
			<div className="min-w-0 flex-1">
				<p className="font-medium text-sm">
					{streak.days > 0 ? streakLabel(streak.days) : "No streak yet"}
				</p>
				<p className="text-muted-foreground text-xs">
					<Link
						className="underline-offset-2 hover:underline"
						href={`/u/${streak.steamId}` as Route}
					>
						See your year of play
					</Link>
				</p>
			</div>
			<StreakChip author={streak.author} days={streak.days} />
		</div>
	);
}

/** Daily tasks of the signed-in user (the page gates sign-in on the server). */
export function Dailies({
	initial,
	playStreak,
}: {
	initial: DailiesState;
	/** Null when the year of play could not be loaded: the card is left out. */
	playStreak?: PlayStreak | null;
}) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<DailiesState>("/api/progression/dailies"),
		queryKey: QUERY_KEY,
	});
	const claim = useMutation({
		mutationFn: (task: DailyTaskKey) =>
			api.post<DailyClaimResponse>(`/api/progression/dailies/${task}/claim`),
		onError: (error) => {
			toast.error(
				error instanceof ApiError
					? error.message
					: "Could not collect the reward. Try again."
			);
			// A cooldown/“not completed” answer means our view is stale.
			queryClient.invalidateQueries({ queryKey: QUERY_KEY });
		},
		onSuccess: (res) => {
			queryClient.setQueryData(QUERY_KEY, res.state);
			invalidateMe();
			taskDoneToast(res.gems);
		},
	});

	const claimWeekly = useMutation({
		mutationFn: (tier: DailiesState["weekly"][number]["key"]) =>
			api.post<WeeklyClaimResponse>(
				`/api/progression/dailies/weekly/${tier}/claim`
			),
		onError: (error) => {
			toast.error(
				error instanceof ApiError
					? error.message
					: "Could not claim the reward. Try again."
			);
			queryClient.invalidateQueries({ queryKey: QUERY_KEY });
		},
		onSuccess: ({ granted, weekly, weeklyHours }) => {
			queryClient.setQueryData<DailiesState>(QUERY_KEY, (old) =>
				old ? { ...old, weekly, weeklyHours } : old
			);
			invalidateMe();
			toast.success("Weekly reward claimed", {
				description: `${granted.reward} added to your inventory.`,
			});
		},
	});

	const site = data.tasks.filter((t) => t.scope === "site");
	const forum = data.tasks.filter((t) => t.scope === "forum");
	const row = (t: DailyTask) => (
		<TaskRow
			claiming={claim.isPending}
			key={t.key}
			onClaim={(k) => claim.mutate(k)}
			streakDay={data.streak.day}
			task={t}
		/>
	);

	return (
		<div className="grid gap-4 lg:grid-cols-2">
			<div className="space-y-4">
				<Section
					description="Each task resets 24 hours after you collect it."
					title="Daily tasks"
				>
					<ul className="divide-y">{site.map(row)}</ul>
				</Section>
				<Section description="Forum activity rewards." title="Forum tasks">
					<ul className="divide-y">{forum.map(row)}</ul>
				</Section>
			</div>
			<div className="space-y-4">
				{playStreak ? (
					<Section
						description="Play on titan.tf servers on days in a row and the fire behind your avatar grows. Tap the flame for the tiers."
						title="Play streak"
					>
						<PlayStreakRow streak={playStreak} />
					</Section>
				) : null}
				<Section
					description={`Post once a day to climb the ${data.streak.maxDay}-day streak (Day N pays N×10 gems).`}
					title="Posting streak"
				>
					<StreakPearls state={data} />
				</Section>
				<WeeklyPlaytime
					claiming={claimWeekly.isPending ? claimWeekly.variables : null}
					onClaim={(tier) => claimWeekly.mutate(tier)}
					tiers={data.weekly}
					weeklyHours={data.weeklyHours}
				/>
			</div>
		</div>
	);
}
