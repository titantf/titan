// The objective of each contract task in the website's words (titantf/titan#981):
// the staff label, else the sentence the hub writes from the Titan Law rule
// (describeRule, as contract-card.tsx and task-bar.tsx do; score contracts use
// a goal of 1 there, a task is CP per hit). The game shows it as the task
// name in the side panel and the ConTracker.
import { describeRule } from "@hype/contracts/law-words";

import { moduleDescriptions, ruleOf } from "../../progression/hub/hub-parts";
import { taskLaw } from "./bot-tasks";
import type { TaskRow } from "./contract-info";

type Rule = Parameters<typeof describeRule>[0];

/** The label when staff wrote one, else the hub's sentence for the rule. */
export function objectiveOf(
	label: string | null | undefined,
	rule: Rule,
	goal: number,
	kind: "score" | "tasks"
): string {
	if (label?.trim()) {
		return label;
	}
	return describeRule(rule, kind === "score" ? 1 : goal).sentence;
}

/** The rule and the staff label of each task, in the order of `tasks`. */
async function taskRules(
	tasks: readonly TaskRow[],
	modules: Map<string, string>
) {
	const descriptions = await moduleDescriptions([...modules.values()]);
	return tasks.map((t) => {
		const module = modules.get(String(t.lawModuleId)) ?? "";
		const law = taskLaw(t, module);
		return {
			goal: Math.max(0, Math.floor(t.goal ?? 0)),
			label: law.text,
			rule: ruleOf(module, law.filter, descriptions),
		};
	});
}

/** One objective per task, in the order of `tasks`. */
export async function taskObjectives(
	tasks: readonly TaskRow[],
	modules: Map<string, string>,
	kind: "score" | "tasks"
): Promise<string[]> {
	const rules = await taskRules(tasks, modules);
	return rules.map(({ goal, label, rule }) =>
		objectiveOf(label, rule, goal, kind)
	);
}

/**
 * The objective of each task with its conditions (maps, modes, "Crits only"),
 * which the hub writes under it: a staff label does not say them.
 */
export async function taskWords(
	tasks: readonly TaskRow[],
	modules: Map<string, string>,
	kind: "score" | "tasks"
): Promise<{ notes: string[]; objective: string }[]> {
	const rules = await taskRules(tasks, modules);
	return rules.map(({ goal, label, rule }) => ({
		notes: describeRule(rule, kind === "score" ? 1 : goal).notes,
		objective: objectiveOf(label, rule, goal, kind),
	}));
}
