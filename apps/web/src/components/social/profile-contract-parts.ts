import {
	displayState,
	fractionDone,
	ms,
	sortContracts,
} from "@/components/contracts-hub/hub-model";
import type { HubContract } from "@/components/contracts-hub/types";

const RUNNING: ReadonlySet<string> = new Set(["active", "late"]);

/** When it was done: finished, or paid when that is all we know. */
const doneAt = (contract: HubContract): number =>
	ms(contract.completedAt) ?? ms(contract.claimedAt) ?? 0;

/**
 * The parts of a profile's Contracts tab (#3638): what runs now, the
 * campaigns on their own, the nearest to done first, and everything done, the
 * latest first.
 */
export function contractParts(list: readonly HubContract[], nowMs: number) {
	const running = list.filter((contract) =>
		RUNNING.has(displayState(contract, nowMs))
	);
	return {
		active: sortContracts(
			running.filter(({ kind }) => kind !== "challenge"),
			nowMs
		),
		campaigns: running
			.filter(({ kind }) => kind === "challenge")
			.toSorted((a, b) => fractionDone(b) - fractionDone(a)),
		finished: list
			.filter((contract) => !RUNNING.has(displayState(contract, nowMs)))
			.toSorted((a, b) => doneAt(b) - doneAt(a)),
	};
}
