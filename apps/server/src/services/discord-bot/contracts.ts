// What /contracts shows: the asker's running contracts, quests and challenge
// packs from the contracts hub (the /contracts page reads the same hub), each
// with its progress and time limit, and the quest and side contract slots.
import type { ContractsHub, HubContract } from "@hype/contracts/contracts-hub";

import { buildHub } from "../progression/hub/hub";
import { findAsker } from "./asker";
import type { ContractRow, ContractsView } from "./progress-schemas";

/** Rows the card has room for. */
const SHOWN = 10;

const isHeld = (
	c: HubContract
): c is HubContract & { status: ContractRow["status"] } =>
	c.status === "active" || c.status === "complete";

/**
 * A quest has no name: its objective is the title. Staff wording when there
 * is one, else the rule's own description and goal, as the hub does for a
 * module it has no sentence for.
 */
function nameOf(c: HubContract): string {
	if (c.name.trim()) {
		return c.name;
	}
	const [task] = c.tasks;
	if (!task) {
		return "Daily contract";
	}
	return (
		task.label?.trim() ||
		`${task.rule.moduleDescription || task.rule.module}: ${task.goal}`
	);
}

/** Score mode fills one bar; tasks mode adds up every task's share. */
function progressOf(c: HubContract): Pick<ContractRow, "goal" | "progress"> {
	if (c.mode === "score") {
		return {
			goal: c.scoreGoal,
			progress: Math.min(c.score, c.scoreGoal),
		};
	}
	let goal = 0;
	let progress = 0;
	for (const t of c.tasks) {
		goal += t.goal;
		progress += Math.min(t.progress, t.goal);
	}
	return { goal, progress };
}

/** The hub as /contracts shows it. Pinned quests and contracts come first. */
export function contractRows(hub: ContractsHub) {
	const held = hub.contracts
		.filter(isHeld)
		.sort((a, b) => Number(b.pinned) - Number(a.pinned));
	return {
		contracts: held.slice(0, SHOWN).map(
			(c): ContractRow => ({
				deadline: c.deadline,
				kind: c.kind,
				name: nameOf(c),
				status: c.status,
				...progressOf(c),
			})
		),
		held: held.length,
		quests: {
			active: held.filter((c) => c.kind === "quest").length,
			max: hub.quests.max,
		},
	};
}

export async function contractsView(
	discordId: string | undefined
): Promise<ContractsView> {
	const asker = await findAsker(discordId);
	if (!asker) {
		return { status: "not_linked" };
	}
	const hub = await buildHub(asker.userId);
	return {
		...contractRows(hub),
		nextRestockAt: hub.jobs.nextRestockAt,
		private: asker.private,
		side: hub.side,
		status: "ok",
	};
}
