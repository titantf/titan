// The player jobs behind some contracts, with all that a card of the board
// needs of them: who may take the job (./board.ts) and what it pays
// (./rewards.ts). One read gives both (#3182).
import { type mongoose, PlayerContractModel } from "@hype/db";

type Id = mongoose.Types.ObjectId;

export interface PlayerJobRow {
	authorId: Id;
	authorSteamId: string;
	contractId: Id;
	endsAt?: Date | null;
	itemRewards?: { itemId: Id; quantity: number }[] | null;
	rewardCents: number;
	status?: string | null;
}

/** The player jobs among `contractIds`; a staff contract has no row. */
export async function playerJobRows(
	contractIds: readonly (Id | string)[]
): Promise<PlayerJobRow[]> {
	return contractIds.length > 0
		? await PlayerContractModel.find(
				{ contractId: { $in: [...contractIds] } },
				{
					authorId: 1,
					authorSteamId: 1,
					contractId: 1,
					endsAt: 1,
					itemRewards: 1,
					rewardCents: 1,
					status: 1,
				}
			).lean<PlayerJobRow[]>()
		: [];
}
