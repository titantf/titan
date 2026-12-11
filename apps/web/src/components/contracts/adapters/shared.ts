import type { ContractRewardLine, UnifiedContract } from "../unified";
import { NO_ACTION } from "../unified";

type Needed = Pick<
	UnifiedContract,
	"id" | "source" | "title" | "objective" | "status"
>;

/** A contract with the feed's defaults for everything not given. */
export function contract(
	fields: Needed & Partial<UnifiedContract>
): UnifiedContract {
	return {
		action: NO_ACTION,
		completedAt: null,
		detailHref: null,
		difficulty: null,
		expiresAt: null,
		goal: 0,
		progress: 0,
		rewards: [],
		startsAt: null,
		...fields,
	};
}

/** Credits, XP, pass XP and gems as reward lines (zeros left out). */
export function currencyRewards(r: {
	credits?: number;
	xp?: number;
	passXp?: number;
	gems?: number;
}): ContractRewardLine[] {
	const lines: ContractRewardLine[] = [];
	for (const kind of ["credits", "xp", "passXp", "gems"] as const) {
		const amount = r[kind] ?? 0;
		if (amount > 0) {
			lines.push({ amount, kind });
		}
	}
	return lines;
}
