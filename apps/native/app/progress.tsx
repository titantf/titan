import type {
	BattlepassDetail,
	BattlepassProgressView,
	CampaignSummary,
	DailiesState,
	DailyClaimResponse,
	DailyTask,
	MyContract,
	QuestsResponse,
	WeeklyClaimResponse,
	WeeklyPlaytimeTier,
} from "@hype/contracts/progression";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native/button";
import { ScrollView, Text, View } from "react-native";

import { ContractRow } from "@/components/contract-row";
import { CurrencyAmount, CurrencyIcon } from "@/components/currency-amount";
import {
	LinkRow,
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
import {
	dailyRewardLabel,
	dailyTaskAction,
	weeklyClaimPath,
	weeklyTierView,
	withWeeklyClaimed,
} from "@/lib/dailies";
import { formatCountdown, formatNumber } from "@/lib/format";
import { openLink, openTarget } from "@/lib/navigate";
import { currentPass, openContracts, passStage } from "@/lib/progress";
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

function useClaimWeekly() {
	const queryClient = useQueryClient();
	return useApiMutation<
		WeeklyPlaytimeTier["key"],
		WeeklyClaimResponse,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.me(), keys.dailies()],
		onError: (_error, _tier, saved) => rollback(queryClient, saved),
		onMutate: async (tier) => {
			const saved = await snapshot(queryClient, [keys.dailies()]);
			queryClient.setQueryData<DailiesState>(keys.dailies(), (state) =>
				state ? withWeeklyClaimed(state, tier) : state
			);
			return saved;
		},
		onSuccess: ({ weekly, weeklyHours }, _tier, { latest }) => {
			if (latest) {
				queryClient.setQueryData<DailiesState>(keys.dailies(), (state) =>
					state ? { ...state, weekly, weeklyHours } : state
				);
			}
		},
		once: true,
		request: (tier) => ({ method: "POST", path: weeklyClaimPath(tier) }),
		// In one line with the daily claims: both write the same answer.
		scope: "dailies",
		successMessage: ({ granted }) =>
			`${granted.reward} added to your inventory`,
	});
}

/** One weekly playtime reward: the hours so far, and Claim when it waits. */
function WeeklyTier({
	claiming,
	onClaim,
	tier,
	weeklyHours,
}: {
	claiming: boolean;
	onClaim: () => void;
	tier: WeeklyPlaytimeTier;
	weeklyHours: number;
}) {
	const view = weeklyTierView(tier, weeklyHours);
	return (
		<View className="flex-1 items-center gap-2 rounded-lg border border-border bg-surface p-2">
			<View accessibilityLabel={view.label} accessible className="items-center">
				<Text className="font-semibold text-foreground">{tier.hours}h</Text>
				<Text className="text-muted text-xs">{view.text}</Text>
			</View>
			{view.claim ? (
				<Button
					accessibilityLabel={`Claim ${tier.reward} for ${tier.hours} hours played`}
					isDisabled={claiming}
					onPress={onClaim}
					size="sm"
				>
					<Button.Label>Claim</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

function Dailies({ state }: { state: DailiesState }) {
	const claim = useClaimDaily();
	const claimWeekly = useClaimWeekly();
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
					<WeeklyTier
						claiming={claimWeekly.isPending}
						key={tier.key}
						onClaim={() => claimWeekly.mutate(tier.key)}
						tier={tier}
						weeklyHours={state.weeklyHours}
					/>
				))}
			</View>
		</View>
	);
}

function PassProgress({
	detail,
	progress,
}: {
	detail: BattlepassDetail;
	progress: BattlepassProgressView;
}) {
	const { levels, maxLevel } = detail;
	const stage = passStage(progress, maxLevel);
	if (stage === "empty") {
		return (
			<Text className="px-4 text-muted text-sm">
				This battle pass has no levels yet.
			</Text>
		);
	}
	const level = (
		<Text className="text-foreground text-sm">
			Level {Math.min(progress.level, maxLevel)} of {maxLevel}
		</Text>
	);
	if (stage === "done") {
		return (
			<View className="gap-2 px-4">
				{level}
				<Text className="text-muted text-xs">Every level reached.</Text>
			</View>
		);
	}
	const next = levels.find((l) => l.level === progress.level + 1);
	return (
		<View className="gap-2 px-4">
			{level}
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
	);
}

function Battlepass({
	campaign,
	now,
}: {
	campaign: CampaignSummary;
	now: number;
}) {
	const detail = useApi<BattlepassDetail>(paths.battlepass(campaign.slug));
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
			{detail.data?.progress ? (
				<PassProgress detail={detail.data} progress={detail.data.progress} />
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
	const now = useNow();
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
	const runs = openContracts(contracts.data?.items ?? [], now);
	const campaign = currentPass(campaigns.data?.items ?? [], now);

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

			{campaign ? <Battlepass campaign={campaign} now={now} /> : null}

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
					{runs.map((contract) => (
						<ContractRow contract={contract} key={contract.run.id} />
					))}
				</View>
			) : (
				<StateView
					empty={{
						description: "Take one on the website, or in game with !contracts.",
						icon: "document-text-outline",
						title: "No contracts in progress",
					}}
					error={contracts.error}
					loading={contracts.loading}
					onRetry={contracts.refresh}
				/>
			)}
			<View className="border-border border-t">
				<LinkRow
					external
					icon="document-text-outline"
					label="Take and claim contracts"
					onPress={() => openTarget({ path: "/contracts", type: "web" })}
				/>
				<LinkRow
					external
					icon="trophy-outline"
					label="Campaigns and event packs"
					onPress={() =>
						openTarget({ path: "/contracts/campaign", type: "web" })
					}
				/>
			</View>
		</ScrollView>
	);
}
