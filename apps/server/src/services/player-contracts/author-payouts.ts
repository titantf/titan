// How many payouts each of some authors made to one player, held jobs
// included: the count behind "one author pays a player 3 times in 7 days". The
// accept asks it for one author inside its transaction, the board for the
// authors of all jobs it lists. Both make the same three reads, however many
// authors there are (#3182).
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import {
	ContractRunModel,
	type mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
} from "@hype/db";
import { ambientSession } from "@hype/db/lib/tx";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

/** Payouts made after this moment count at `now` (the rolling window). */
export const payoutWindowStart = (now: Date): Date =>
	new Date(now.getTime() - L.payoutWindowDays * DAY_MS);

/**
 * By author id: the payouts they made to the player in the window, plus the
 * jobs of theirs the player holds now. Each of those is paid at its turn-in,
 * so one more could be finished for nothing. An author without any has 0.
 */
export async function payoutsAndHeld(
	authorIds: readonly Id[],
	userId: Id,
	now: Date,
	session?: mongoose.ClientSession
): Promise<Map<string, number>> {
	const counts = new Map(authorIds.map((id) => [String(id), 0]));
	if (counts.size === 0) {
		return counts;
	}
	const opts = session ? { session } : {};
	const authors = { $in: [...authorIds] };
	const readPayouts = async () =>
		await PlayerContractPayoutModel.find(
			{
				authorId: authors,
				completerId: userId,
				paidAt: { $gt: payoutWindowStart(now) },
			},
			{ authorId: 1 },
			opts
		).lean<{ authorId: Id }[]>();
	const readJobs = async () =>
		await PlayerContractModel.find(
			{ authorId: authors, settledAt: null },
			{ authorId: 1, contractId: 1 },
			opts
		).lean<{ authorId: Id; contractId: Id }[]>();
	const readHeld = async () =>
		await ContractRunModel.find(
			{ status: { $in: ["active", "complete"] }, userId },
			{ contractId: 1 },
			opts
		).lean<{ contractId: Id }[]>();
	// A transaction takes one read at a time; without one all go at once.
	const [payouts, jobs, held] =
		(session ?? ambientSession())
			? [await readPayouts(), await readJobs(), await readHeld()]
			: await Promise.all([readPayouts(), readJobs(), readHeld()]);
	const authorOf = new Map(
		jobs.map((job) => [String(job.contractId), job.authorId])
	);
	const paying = [
		...payouts.map((payout) => payout.authorId),
		...held.flatMap((run) => authorOf.get(String(run.contractId)) ?? []),
	];
	for (const author of paying) {
		const key = String(author);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}
