import type {
	BattlepassDetail,
	CampaignSummary,
	DailiesState,
	DailyClaimResponse,
	DailyTask,
	MyContract,
	QuestsResponse,
	WeeklyClaimResponse,
	WeeklyPlaytimeTier,
} from "@hype/contracts/progression";
import { tierSegments } from "@hype/contracts/steps";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";

import { ContractRow } from "@/components/contract-row";
import { CurrencyAmount } from "@/components/currency-amount";
import { DailyTaskRow } from "@/components/daily-task-row";
import { PassProgress } from "@/components/pass-progress";
import { StepRow } from "@/components/timeline";
import {
	LinkRow,
	Pill,
	ProgressBar,
	Refresh,
	SectionTitle,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { WeeklyPlaytime } from "@/components/weekly-playtime";
import { rollback, snapshot } from "@/hooks/optimistic";
import { type ApiState, useApi, usePullToRefresh } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { resetPassed, weeklyClaimPath, withWeeklyClaimed } from "@/lib/dailies";
import { formatCountdown, formatNumber } from "@/lib/format";
import { openTarget } from "@/lib/navigate";
import { currentPass, openContracts, questNote } from "@/lib/progress";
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
		invalidate: (task, result) => [
			keys.me(),
			// Refused for a player who left the group: that is asked again.
			...(task === "steamGroup" ? [keys.steamGroup()] : []),
			// After a failure the rolled back list can be wrong (already claimed,
			// or an earlier failed claim still in it): ask the server.
			...(result ? [] : [keys.dailies()]),
		],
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

function Dailies({ state }: { state: DailiesState }) {
	const claim = useClaimDaily();
	const claimWeekly = useClaimWeekly();
	const queryClient = useQueryClient();
	const now = useNow();
	// The screen stayed open past a reset: the button comes with the answer.
	useEffect(() => {
		if (resetPassed(state, now)) {
			queryClient.invalidateQueries({ queryKey: keys.dailies() });
		}
	}, [now, queryClient, state]);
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
				<StepRow
					label={`Activity streak: day ${state.streak.day} of ${state.streak.maxDay}`}
					segments={tierSegments(state.streak.day, state.streak.maxDay, 0)}
				/>
			</View>
			<View className="border-border border-t">
				{state.tasks.map((task) => (
					<DailyTaskRow
						claiming={claim.isPending && claim.variables === task.key}
						key={task.key}
						now={now}
						onClaim={() => claim.mutate(task.key)}
						task={task}
					/>
				))}
			</View>
			<SectionTitle>Weekly playtime</SectionTitle>
			<WeeklyPlaytime
				claiming={claimWeekly.isPending}
				onClaim={(key) => claimWeekly.mutate(key)}
				tiers={state.weekly}
				weeklyHours={state.weeklyHours}
			/>
		</View>
	);
}

function Battlepass({
	campaign,
	detail,
	now,
}: {
	campaign: CampaignSummary;
	detail: ApiState<BattlepassDetail>;
	now: number;
}) {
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
					compact
					empty={{
						icon: "ribbon-outline",
						title: "Play on our servers to level up",
					}}
					error={detail.error}
					loading={detail.loading}
					onRetry={detail.refresh}
				/>
			)}
		</View>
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
	const campaign = currentPass(campaigns.data?.items ?? [], now);
	// Read here, so that a pull asks for the player's level and XP again too.
	const pass = useApi<BattlepassDetail>(
		userId && campaign ? paths.battlepass(campaign.slug) : null
	);
	const pull = usePullToRefresh(
		dailies.refresh,
		quests.refresh,
		contracts.refresh,
		campaigns.refresh,
		pass.refresh
	);

	if (!userId) {
		return (
			<SignInPrompt message="Sign in to claim daily rewards and track quests." />
		);
	}

	const active = quests.data?.active ?? [];
	const runs = openContracts(contracts.data?.items ?? [], now);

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
					compact
					error={dailies.error}
					loading={dailies.loading}
					onRetry={dailies.refresh}
				/>
			)}

			{campaign ? (
				<Battlepass campaign={campaign} detail={pass} now={now} />
			) : null}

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
							{questNote(quest) ? (
								<Text className="text-muted text-xs">{questNote(quest)}</Text>
							) : null}
						</View>
					))}
				</View>
			) : (
				<StateView
					compact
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
					compact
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
