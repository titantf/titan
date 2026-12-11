import type { ContractCardData, ContractSetData } from "../types";
import type { UnifiedContract } from "../unified";
import { NO_ACTION, unifiedId } from "../unified";
import { contract, currencyRewards } from "./shared";

/**
 * A new daily or weekly contract (ContractCardData, the eng/daily-contracts
 * shape). They are handed out, so an open one is already active.
 */
export function fromContractCard(
	c: ContractCardData,
	set: Pick<ContractSetData, "kind" | "resetsAt" | "rerollsLeft">
): UnifiedContract {
	const done = c.completedAt !== null;
	const canReroll = !done && c.rerollable && set.rerollsLeft > 0;
	return contract({
		action: canReroll ? { kind: "reroll", label: "Reroll" } : NO_ACTION,
		completedAt: c.completedAt,
		difficulty: c.difficulty,
		expiresAt: set.resetsAt,
		goal: c.goal,
		id: unifiedId(set.kind, c.id),
		map: c.map ?? null,
		objective: c.objective,
		progress: c.progress,
		rewards: currencyRewards(c.reward),
		source: set.kind,
		status: done ? "done" : "active",
		tf2Class: c.tf2Class ?? null,
		title: c.title,
		...(c.unit ? { unit: c.unit } : {}),
	});
}

export const fromContractSet = (set: ContractSetData): UnifiedContract[] =>
	set.contracts.map((c) => fromContractCard(c, set));
