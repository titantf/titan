// Player jobs (paid player contracts, services/player-contracts) in the
// contract handlers of ./contracts.ts. Held off by the fail-closed
// PLAYER_JOBS_COMMUNITY_ENABLED flag (money.md 2: a community server could
// produce paid completions): while it is not exactly true, a player job can
// neither be accepted nor paid in game.
import type { mongoose } from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import { featureOn } from "../../../lib/feature-gate";
import {
	acceptPlayerContract,
	payPlayerTurnIn,
} from "../../player-contracts/game";
import type { EventCtx } from "../core/registry";
import type { ContractInfo } from "./contract-info";

type Id = mongoose.Types.ObjectId;

const playerJobsOn = () => featureOn("PLAYER_JOBS_COMMUNITY_ENABLED");

function rejectWhenOff(ctx: EventCtx): void {
	if (!playerJobsOn()) {
		ctx.reject(
			"CONTRACT_DISABLED",
			"This contract is not available right now."
		);
	}
}

/** `contracts.accept` of a player job: the flag, then its gates and hold. */
export async function acceptPlayerJob(
	ctx: EventCtx,
	info: Pick<ContractInfo, "id">
): Promise<void> {
	rejectWhenOff(ctx);
	await acceptPlayerContract(ctx, info.id);
}

/**
 * `contracts.turnIn` of a player job (the run is already flipped to
 * rewarded; a reject rolls that back): paid from the author's escrow, never
 * through the reward kernel (it mints).
 */
export async function turnInPlayerJob(
	ctx: EventCtx,
	run: {
		_id: Id;
		acceptedAt?: Date | null;
		completedAt?: Date | null;
		contractId: Id;
		userId: Id;
	},
	info: Pick<ContractInfo, "id" | "name">
): Promise<{ name: string; rewards: RewardView[]; skipped: string[] }> {
	rejectWhenOff(ctx);
	const paid = await payPlayerTurnIn(ctx, run, info);
	return { name: info.name, ...paid };
}
