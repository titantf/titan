// The numbers of the Contractor coin (#6324). Contracts that players write do
// not count toward it, as with contract ranks and flair. They did until this
// file came, so a player keeps the best coin noted for them
// (`achievement_tiers`), also when their number is lower now.
import type { AchievementNumbers } from "@hype/contracts/achievements";
import { AchievementTierModel, type mongoose } from "@hype/db";

import {
	contractsCompleted,
	finishedContractRuns,
} from "../stats/contracts-done";

export interface ContractorRuns {
	/** Every finished run: the profile's number. */
	all: number;
	/** The runs that count toward the coin. */
	counted: number;
	/** The best coin noted for the player, -1 for none. */
	tier: number;
}

export async function contractorRunsOf(
	userId: mongoose.Types.ObjectId
): Promise<ContractorRuns> {
	const [runs, best] = await Promise.all([
		finishedContractRuns(userId),
		AchievementTierModel.findOne(
			{ achievement: "contractor", userId },
			{ tier: 1 }
		)
			.sort({ tier: -1 })
			.lean<{ tier: number } | null>(),
	]);
	return { ...runs, tier: best?.tier ?? -1 };
}

/** What the coin reads: the runs that count and the legacy quests. */
export const contractorCoin = (
	{ counted, tier }: ContractorRuns,
	questsCompleted: unknown
): NonNullable<AchievementNumbers["contractorCoin"]> => ({
	contracts: contractsCompleted(counted, questsCompleted),
	tier,
});
