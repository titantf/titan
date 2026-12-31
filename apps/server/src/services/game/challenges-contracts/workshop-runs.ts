// Workshop contracts (a player wrote and pays them, `Contract.kind` "player")
// never count toward anything else the finished player works for: no contract
// ranks and no flair. Their runs carry the category "job" like a market
// contract, so a count of finished runs has to leave them out here.
import { ContractModel, type mongoose } from "@hype/db";

type Id = mongoose.Types.ObjectId;

/** Which of these contracts are workshop contracts, as id strings. */
export async function workshopContracts(
	contractIds: readonly Id[],
	session?: mongoose.ClientSession
): Promise<Set<string>> {
	if (contractIds.length === 0) {
		return new Set();
	}
	const rows = await ContractModel.find(
		{ _id: { $in: contractIds }, kind: "player" },
		{ _id: 1 },
		session ? { session } : {}
	).lean();
	return new Set(rows.map((row) => String(row._id)));
}
