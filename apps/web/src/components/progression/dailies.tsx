"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { GemsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { ItemPicture } from "@/components/items/item-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { TodoMark } from "@/components/site/section-count";
import { AuthorAvatar } from "@/components/social/author";
import { CountStepper } from "@/components/steps/stepper";
import { StreakChip, StreakFire } from "@/components/streaks/streak-fire";
import {
	streakIntensity,
	streakLabel,
} from "@/components/streaks/streak-tiers";
import type { StreakAuthor } from "@/components/streaks/streak-tiers-dialog";
import { useInvalidateMe } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { ApiError, api } from "@/lib/api-client";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { qualityTextColor } from "@/lib/name-color";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { BattleStreakCard } from "./battle-streak";
import { Section } from "./section";
import { type TaskBlock, useSteamGroupTask } from "./steam-group-task";
import { taskDoneToast } from "./task-toast";
import type {
	DailiesState,
	DailyClaimResponse,
	DailyTask,
	DailyTaskKey,
	WeeklyClaimResponse,
} from "./types";
import {
	DAILIES_KEY,
	resetPassed,
	useClaimAll,
	waitingRewards,
} from "./use-claim-all";
import { WeeklyPlaytime } from "./weekly-playtime";

/** The site's own chest picture; the frame takes the colour of its quality. */
const CHEST_IMAGE = "images/items/miscellaneous/chest.png";
/** How often an open page looks for a reset, and asks for the new state after it. */
const RESET_CHECK_MS = 30_000;

/** The day the next post counts as, and what it pays. */
function PostingStreak({ streak }: { streak: DailiesState["streak"] }) {
	const day = Math.max(1, streak.day);
	const next = streak.pearls.find(({ done }) => !done);
	return (
		<div className="space-y-2 px-3 pb-3 text-sm">
			<p className="flex flex-wrap items-baseline justify-between gap-x-3">
				<span className="font-medium tabular-nums">
					Day {day} of {streak.maxDay}
				</span>
				<span className="text-muted-foreground text-xs">
					{next?.gems ? (
						<>
							Next post: <CurrencyAmount amount={next.gems} currency="gems" />
						</>
					) : (
						"Your first post starts it"
					)}
				</span>
			</p>
			<CountStepper max={streak.maxDay} value={day - 1} />
			{next?.chest ? (
				<p
					className="flex items-center justify-end gap-2 font-medium text-xs"
					style={{ color: qualityTextColor(next.chest.quality) }}
				>
					<ItemPicture
						alt=""
						className="size-10"
						item={{ image: CHEST_IMAGE, itemId: null, ...next.chest }}
						preview={false}
					/>
					+ {next.chest.name}
				</p>
			) : null}
		</div>
	);
}

const gemWord = (n: number): string => (n === 1 ? "gem" : "gems");

function TaskRow({
	blocked,
	task,
	streakDay,
	onClaim,
	claiming,
}: {
	/** Shown in place of the hint and the button while it cannot be collected. */
	blocked?: TaskBlock | null;
	task: DailyTask;
	streakDay: number;
	onClaim: (key: DailyTaskKey) => void;
	claiming: boolean;
}) {
	const title =
		task.key === "post" && task.available && streakDay > 0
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
		status = <CurrencyText>{blocked?.text ?? task.hint}</CurrencyText>;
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
				<p className="font-medium text-sm">
					{title}
					<TodoMark
						className="ml-1.5 align-middle"
						id={task.key}
						kinds={["daily-reward"]}
					/>
				</p>
				<p className="text-muted-foreground text-xs">{status}</p>
				{blocked ? (
					<div className="mt-2 flex flex-wrap gap-2">{blocked.actions}</div>
				) : null}
			</div>
			{task.gems === null ? (
				<Badge variant="outline">
					{streakDay > 0 ? "Streak reward" : "Starts your streak"}
				</Badge>
			) : (
				<Badge className="font-mono" variant="outline">
					<GemsIcon aria-hidden="true" />
					<Num value={task.gems} />
					<span className="sr-only">{gemWord(task.gems)}</span>
				</Badge>
			)}
			{task.available && !blocked ? (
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
	const now = useNow(RESET_CHECK_MS);
	const { data } = useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<DailiesState>("/api/progression/dailies"),
		queryKey: DAILIES_KEY,
		// The page stayed open past a reset: the Claim button comes with the answer.
		refetchInterval: livePoll<DailiesState>((read) =>
			read && resetPassed(read, now) ? RESET_CHECK_MS : false
		),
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
			queryClient.invalidateQueries({ queryKey: DAILIES_KEY });
		},
		onSuccess: async (res) => {
			await putAnswer(queryClient, DAILIES_KEY, res.state);
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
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
			queryClient.invalidateQueries({ queryKey: DAILIES_KEY });
		},
		onSuccess: async ({ granted, weekly, weeklyHours }) => {
			// A read from before the claim would put the Claim button back.
			await queryClient.cancelQueries({ exact: true, queryKey: DAILIES_KEY });
			queryClient.setQueryData<DailiesState>(DAILIES_KEY, (old) =>
				old ? { ...old, weekly, weeklyHours } : old
			);
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
			invalidateMe();
			toast.success("Weekly reward claimed", {
				description: `${granted.reward} added to your inventory.`,
			});
		},
	});

	const site = data.tasks.filter((t) => t.scope === "site");
	const forum = data.tasks.filter((t) => t.scope === "forum");
	const groupTask = data.tasks.find((t) => t.key === "steamGroup");
	const steamGroup = useSteamGroupTask(
		groupTask?.available ?? false,
		groupTask?.hint ?? ""
	);
	const claimAll = useClaimAll(DAILIES_KEY);
	const waiting = waitingRewards(
		data,
		steamGroup.blocked || steamGroup.checking ? "steamGroup" : null
	);
	const row = (t: DailyTask) => (
		<TaskRow
			blocked={t === groupTask ? steamGroup.blocked : null}
			claiming={
				claim.isPending ||
				claimAll.isPending ||
				(t === groupTask && steamGroup.checking)
			}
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
					action={
						waiting.length > 1 ? (
							<Button
								busy={claimAll.isPending}
								disabled={claim.isPending || claimWeekly.isPending}
								onClick={() => claimAll.mutate(waiting)}
								size="sm"
							>
								Claim all {waiting.length}
							</Button>
						) : null
					}
					description="Each task resets 24 hours after you collect it. The Steam group reward resets at 00:00 UTC."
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
					description={`Post once a day to climb the ${data.streak.maxDay}-day streak. Day 1 pays 10 gems and each day after it 10 more. Day ${data.streak.maxDay} also gives an Uncommon Chest.`}
					title="Posting streak"
				>
					<PostingStreak streak={data.streak} />
				</Section>
				{data.battleStreak ? (
					<BattleStreakCard streak={data.battleStreak} />
				) : null}
				<WeeklyPlaytime
					busy={claimAll.isPending}
					claiming={claimWeekly.isPending ? claimWeekly.variables : null}
					onClaim={(tier) => claimWeekly.mutate(tier)}
					tiers={data.weekly}
					weeklyHours={data.weeklyHours}
				/>
			</div>
		</div>
	);
}
