import type {
	BattlepassDetail,
	CampaignSummary,
	DailiesState,
	DailyClaimResponse,
	DailyTask,
	MyContract,
	QuestsResponse,
} from "@hype/contracts/progression";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native/button";
import { ScrollView, Text, View } from "react-native";

import { CurrencyAmount, CurrencyIcon } from "@/components/currency-amount";
import {
	Pill,
	ProgressBar,
	Refresh,
	SectionTitle,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { dailyRewardLabel, dailyTaskAction } from "@/lib/dailies";
import { formatCountdown, formatNumber } from "@/lib/format";
import { openLink } from "@/lib/navigate";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function useClaimDaily() {
	const queryClient = useQueryClient();
	return useApiMutation<
		DailyTask["key"],
		DailyClaimResponse,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.me()],
		onError: (_error, _task, saved) => rollback(queryClient, saved),
		onMutate: async (task) => {
			const saved = await snapshot(queryClient, [keys.dailies()]);
			queryClient.setQueryData<DailiesState>(keys.dailies(), (state) =>
				state
					? {
							...state,
							tasks: state.tasks.map((t) =>
								t.key === task ? { ...t, available: false } : t
							),
						}
					: state
			);
			return saved;
		},
		onSuccess: (result, _task, { latest }) => {
			// A newer claim is still queued: its answer will carry the state.
			if (latest) {
				queryClient.setQueryData(keys.dailies(), result.state);
			}
		},
		once: true,
		request: (task) => ({ method: "POST", path: paths.dailyClaim(task) }),
		// Claims run one at a time, so claim 1's answer never re-shows claim 2.
		scope: "dailies",
		successMessage: (result) =>
			result.gems > 0 ? `+${formatNumber(result.gems)} gems` : "Claimed",
	});
}

function Dailies({ state }: { state: DailiesState }) {
	const claim = useClaimDaily();
	const now = useNow();
	return (
		<View>
			<SectionTitle
				action={<CurrencyAmount amount={state.gems} currency="gems" />}
			>
				Daily rewards
			</SectionTitle>
			<View className="gap-2 px-4 pb-2">
				<Text className="text-foreground text-sm">
					Streak day {state.streak.day} of {state.streak.maxDay}
				</Text>
				<ProgressBar
					goal={state.streak.maxDay}
					label="Activity streak"
					progress={state.streak.day}
				/>
			</View>
			<View className="border-border border-t">
				{state.tasks.map((task) => (
					<View
						className="flex-row items-center gap-3 border-border border-b px-4 py-3"
						key={task.key}
					>
						<View className="flex-1">
							<Text className="text-foreground text-sm">{task.title}</Text>
							<Text className="text-muted text-xs">
								{task.available
									? task.hint
									: `Claimed · resets in ${task.resetsAt ? formatCountdown(task.resetsAt, now) : "24h"}`}
							</Text>
						</View>
						<DailyTaskAction
							claiming={claim.isPending && claim.variables === task.key}
							onClaim={() => claim.mutate(task.key)}
							task={task}
						/>
					</View>
				))}
			</View>
			<View className="flex-row gap-2 px-4 pt-3">
				{state.weekly.map((tier) => (
					<View
						accessibilityLabel={`${tier.hours} hours played this week: ${tier.claimed ? "claimed" : "not claimed"}`}
						accessible
						className="flex-1 items-center rounded-lg border border-border bg-surface p-2"
						key={tier.key}
					>
						<Text className="font-semibold text-foreground">{tier.hours}h</Text>
						<Text className="text-muted text-xs">
							{tier.claimed
								? "Claimed"
								: `${Math.min(state.weeklyHours, tier.hours)} / ${tier.hours} h`}
						</Text>
					</View>
				))}
			</View>
		</View>
	);
}

function Battlepass({ campaign }: { campaign: CampaignSummary }) {
	const detail = useApi<BattlepassDetail>(paths.battlepass(campaign.slug));
	const now = useNow();
	const progress = detail.data?.progress;
	const maxLevel = detail.data?.maxLevel ?? 0;
	const next = detail.data?.levels.find(
		(l) => l.level === (progress?.level ?? 0) + 1
	);
	return (
		<View>
			<SectionTitle
				action={
					<Text className="text-muted text-xs">
						ends in {formatCountdown(campaign.endsAt, now)}
					</Text>
				}
			>
				{campaign.name}
			</SectionTitle>
			{progress ? (
				<View className="gap-2 px-4">
					<Text className="text-foreground text-sm">
						Level {progress.level} of {maxLevel}
					</Text>
					<ProgressBar
						goal={progress.xpPerLevel}
						label={`XP toward level ${progress.level + 1}`}
						progress={progress.xp}
					/>
					<Text className="text-muted text-xs">
						{formatNumber(progress.xp)} / {formatNumber(progress.xpPerLevel)} XP
						{next && next.items.length > 0
							? ` · next: ${next.items.map((i) => i.name).join(", ")}`
							: ""}
					</Text>
				</View>
			) : (
				<StateView
					empty={{
						icon: "ribbon-outline",
						title: "Play on our servers to level up",
					}}
					error={detail.error}
					loading={detail.loading}
				/>
			)}
		</View>
	);
}

/** Claim (manual tasks), Go to the task (automatic ones) or Done. */
function DailyTaskAction({
	claiming,
	onClaim,
	task,
}: {
	claiming: boolean;
	onClaim: () => void;
	task: DailyTask;
}) {
	const action = dailyTaskAction(task);
	if (action === "done") {
		return <Pill>Done</Pill>;
	}
	if (action === "go") {
		return (
			<Button
				accessibilityHint="The reward is collected automatically once the task is done"
				accessibilityLabel={`Go to ${task.title} (${dailyRewardLabel(task.gems)})`}
				onPress={() => openLink(task.href)}
				size="sm"
				variant="secondary"
			>
				<Button.Label>Go</Button.Label>
			</Button>
		);
	}
	return (
		<Button
			accessibilityLabel={`Claim ${dailyRewardLabel(task.gems)} for ${task.title}`}
			isDisabled={claiming}
			onPress={onClaim}
			size="sm"
		>
			{task.gems === null ? null : <CurrencyIcon currency="gems" />}
			<Button.Label>
				{task.gems === null ? "Claim" : `+${task.gems}`}
			</Button.Label>
		</Button>
	);
}

export default function ProgressScreen() {
	const userId = useUserId();
	const dailies = useApi<DailiesState>(userId ? paths.dailies : null);
	const quests = useApi<QuestsResponse>(userId ? paths.quests : null);
	const contracts = useApi<{ items: MyContract[] }>(
		userId ? paths.contractsMine : null
	);
	const campaigns = useApi<{ items: CampaignSummary[] }>(paths.battlepasses);
	const pull = usePullToRefresh(
		dailies.refresh,
		quests.refresh,
		contracts.refresh,
		campaigns.refresh
	);

	if (!userId) {
		return (
			<SignInPrompt message="Sign in to claim daily rewards and track quests." />
		);
	}

	const active = quests.data?.active ?? [];
	const runs = (contracts.data?.items ?? []).filter((run) => !run.completed);
	const campaign = campaigns.data?.items.find((c) => !c.ended);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			{dailies.data ? (
				<Dailies state={dailies.data} />
			) : (
				<StateView
					error={dailies.error}
					loading={dailies.loading}
					onRetry={dailies.refresh}
				/>
			)}

			{campaign ? <Battlepass campaign={campaign} /> : null}

			<SectionTitle>Quests</SectionTitle>
			{active.length > 0 ? (
				<View className="border-border border-t">
					{active.map((quest) => (
						<View
							className="gap-1.5 border-border border-b px-4 py-3"
							key={quest.id}
						>
							<View className="flex-row items-start gap-2">
								<Text className="flex-1 text-foreground text-sm">
									{quest.description}
								</Text>
								{quest.hard ? <Pill>Hard</Pill> : null}
								{quest.rarity ? <Pill>{quest.rarity}</Pill> : null}
							</View>
							<ProgressBar
								goal={quest.points}
								label={quest.description}
								progress={quest.progress}
							/>
							<Text className="text-muted text-xs">
								{formatNumber(Math.min(quest.progress, quest.points))} /{" "}
								{formatNumber(quest.points)}
							</Text>
						</View>
					))}
				</View>
			) : (
				<StateView
					empty={{
						description: "Quests are picked up in-game on titan.tf servers.",
						icon: "flag-outline",
						title: "No active quests",
					}}
					error={quests.error}
					loading={quests.loading}
					onRetry={quests.refresh}
				/>
			)}

			<SectionTitle>Contracts</SectionTitle>
			{runs.length > 0 ? (
				<View className="border-border border-t">
					{runs.map((run) => (
						<View
							className="gap-2 border-border border-b px-4 py-3"
							key={run.id}
						>
							<Text className="font-medium text-foreground text-sm">
								{run.contract?.name ?? "Contract"}
							</Text>
							{run.tasks.map((task) => (
								<View className="gap-1" key={task.id}>
									<Text className="text-muted text-xs">
										{task.description} ·{" "}
										{formatNumber(Math.min(task.progress, task.goal))}/
										{formatNumber(task.goal)}
									</Text>
									<ProgressBar
										goal={task.goal}
										label={task.description}
										progress={task.progress}
									/>
								</View>
							))}
						</View>
					))}
				</View>
			) : (
				<StateView
					empty={{
						description: "Accept contracts in-game to track them here.",
						icon: "document-text-outline",
						title: "No contracts in progress",
					}}
					error={contracts.error}
					loading={contracts.loading}
					onRetry={contracts.refresh}
				/>
			)}
		</ScrollView>
	);
}
