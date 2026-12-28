import type { DailyTask, SteamGroupStatus } from "@hype/contracts/progression";
import { Button } from "heroui-native/button";
import { Linking, Text, View } from "react-native";

import { CurrencyIcon } from "@/components/currency-amount";
import { Pill } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import {
	dailyRewardLabel,
	dailyTaskAction,
	doneOnWebsite,
	STEAM_GROUP_URL,
	steamGroupBlock,
} from "@/lib/dailies";
import { formatCountdown } from "@/lib/format";
import { openLink, openTarget } from "@/lib/navigate";
import { paths } from "@/lib/query-keys";

/** Back from Steam, the group is asked again when the answer is this old. */
const GROUP_STALE_MS = 5000;

/**
 * Whether the player can collect the Steam group reward: asked only while it
 * is open, and again when they come back from Steam.
 */
function useSteamGroup(open: boolean) {
	const status = useApi<SteamGroupStatus>(
		open ? paths.steamGroup : null,
		undefined,
		{ staleTime: GROUP_STALE_MS }
	);
	// Offline the claim waits for the connection, as every other one.
	const state =
		status.error && !status.offline ? "unavailable" : status.data?.state;
	return {
		block: open ? steamGroupBlock(state) : null,
		checking: status.loading || status.refreshing,
		refresh: status.refresh,
	};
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
				onPress={() =>
					doneOnWebsite(task)
						? openTarget({ path: task.href, type: "web" })
						: openLink(task.href)
				}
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

/** One daily task: what to do, or when it opens again, with its button. */
export function DailyTaskRow({
	claiming,
	now,
	onClaim,
	task,
}: {
	claiming: boolean;
	now: number;
	onClaim: () => void;
	task: DailyTask;
}) {
	const group = useSteamGroup(task.key === "steamGroup" && task.available);
	const { block } = group;
	return (
		<View className="gap-2 border-border border-b px-4 py-3">
			<View className="flex-row items-center gap-3">
				<View className="flex-1">
					<Text className="text-foreground text-sm">{task.title}</Text>
					<Text className="text-muted text-xs">
						{task.available
							? task.hint
							: `Claimed · resets in ${task.resetsAt ? formatCountdown(task.resetsAt, now) : "24h"}`}
					</Text>
				</View>
				{block ? null : (
					<DailyTaskAction
						claiming={claiming || group.checking}
						onClaim={onClaim}
						task={task}
					/>
				)}
			</View>
			{block ? (
				<>
					<Text className="text-foreground text-xs">{block.text}</Text>
					<View className="flex-row gap-2">
						{block.join ? (
							<Button
								accessibilityHint="Opens Steam"
								onPress={() => {
									Linking.openURL(STEAM_GROUP_URL).catch(() => undefined);
								}}
								size="sm"
							>
								<Button.Label>Join the group</Button.Label>
							</Button>
						) : null}
						<Button
							isDisabled={group.checking}
							onPress={group.refresh}
							size="sm"
							variant="secondary"
						>
							<Button.Label>Check again</Button.Label>
						</Button>
					</View>
				</>
			) : null}
		</View>
	);
}
