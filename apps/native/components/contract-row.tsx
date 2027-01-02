import type { MyContract } from "@hype/contracts/progression";
import { partSegments, segmentState } from "@hype/contracts/steps";
import { Button } from "heroui-native/button";
import { Text, View } from "react-native";

import { TimelineDown } from "@/components/timeline";
import { ProgressBar } from "@/components/ui";
import { formatNumber } from "@/lib/format";
import { openTarget } from "@/lib/navigate";
import type { OpenContract } from "@/lib/progress";

/** Where and how a task counts: maps, modes, "Crits only". */
function TaskNotes({ task }: { task: MyContract["tasks"][number] }) {
	return task.notes?.length ? (
		<Text className="text-muted text-xs">{task.notes.join(" · ")}</Text>
	) : null;
}

/** What one task asks and how far it is. */
function TaskText({ task }: { task: MyContract["tasks"][number] }) {
	return (
		<>
			<Text className="text-muted text-xs">
				{task.description} · {formatNumber(Math.min(task.progress, task.goal))}/
				{formatNumber(task.goal)}
			</Text>
			<TaskNotes task={task} />
		</>
	);
}

/** Several tasks on one timeline. */
function Tasks({ tasks }: Pick<MyContract, "tasks">) {
	const parts = partSegments(
		tasks.map(({ goal, id, progress }) => ({
			count: { have: progress, need: goal },
			done: progress >= goal,
			id: String(id),
		}))
	);
	return (
		<TimelineDown
			label="Tasks"
			noun="Task"
			size="sm"
			stops={parts.flatMap((part, i) => {
				const task = tasks[i];
				return task
					? [
							{
								id: part.id,
								over: <TaskText task={task} />,
								reached: false,
								share: part.done ? 1 : (part.share ?? 0),
								state: segmentState(part),
							},
						]
					: [];
			})}
		/>
	);
}

/** The points of a score contract, a bar for one task, or a stage for each. */
function ContractProgress({ run }: { run: MyContract }) {
	const { score = 0, scoreGoal = 0, tasks } = run;
	if (scoreGoal > 0) {
		const points = formatNumber(Math.min(score, scoreGoal));
		return (
			<View className="gap-1">
				<Text className="text-muted text-xs">
					{points} / {formatNumber(scoreGoal)} CP
				</Text>
				<ProgressBar
					goal={scoreGoal}
					label="Contract points"
					progress={score}
				/>
				{tasks.map((task) => (
					<View key={task.id}>
						<Text className="text-muted text-xs">
							{task.description} · +{formatNumber(task.goal)} CP
						</Text>
						<TaskNotes task={task} />
					</View>
				))}
			</View>
		);
	}
	const [only] = tasks;
	return tasks.length === 1 && only ? (
		<View className="gap-1">
			<TaskText task={only} />
			<ProgressBar
				goal={only.goal}
				label={only.description}
				progress={only.progress}
			/>
		</View>
	) : (
		<Tasks tasks={tasks} />
	);
}

/** One held contract; a finished one is claimed on the website or in game. */
export function ContractRow({ contract }: { contract: OpenContract }) {
	const { line, ready, run } = contract;
	const name = run.contract?.name ?? "Contract";
	return (
		<View className="gap-2 border-border border-b px-4 py-3">
			<View className="flex-row items-center gap-3">
				<View className="flex-1">
					<Text className="font-medium text-foreground text-sm">{name}</Text>
					{line ? <Text className="text-muted text-xs">{line}</Text> : null}
				</View>
				{ready ? (
					<Button
						accessibilityHint="Opens the website"
						accessibilityLabel={`Claim ${name}`}
						onPress={() => openTarget({ path: "/contracts", type: "web" })}
						size="sm"
					>
						<Button.Label>Claim</Button.Label>
					</Button>
				) : null}
			</View>
			<ContractProgress run={run} />
		</View>
	);
}
