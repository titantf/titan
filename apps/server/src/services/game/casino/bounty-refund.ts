// The open bounties on a player who deletes their account: nobody can collect
// them any more, so the credits go back to whoever placed them.
import { GameBountyModel, type mongoose, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit, formatCredits } from "@hype/db/lib/wallet";

import { notify } from "../../core/notifications";

type ObjectId = mongoose.Types.ObjectId;

interface HeldBounty {
	_id: ObjectId;
	amountCents: number;
	placerUserId?: ObjectId | null;
}

/**
 * Take one open bounty out and pay it back, in one step, so a second run pays
 * nothing. False when it was collected in the meantime.
 */
const payBack = ({ _id, amountCents, placerUserId }: HeldBounty) =>
	withTransaction(async (session) => {
		const { deletedCount } = await GameBountyModel.deleteOne(
			{ _id, status: "open" },
			{ session }
		);
		if (deletedCount === 0) {
			return false;
		}
		// A placer who left the site has no balance to pay to.
		const placer =
			placerUserId && amountCents > 0
				? await ProfileModel.exists({ userId: placerUserId }).session(session)
				: null;
		if (placerUserId && placer) {
			await credit(placerUserId, "credits", amountCents, {
				reason: "casino.bounty.back",
				ref: { id: _id, type: "GameBounty" },
				session,
			});
			await notify(
				{
					category: "casino",
					href: "/leaderboards/bounties",
					message: `The player you placed a bounty on deleted their account. You got your $${formatCredits(amountCents)} back.`,
					recipientId: placerUserId,
					title: "Bounty paid back",
					type: "casino.bountyBack",
				},
				session
			);
		}
		return true;
	});

/**
 * End every open bounty on a player whose account goes. Found by both of their
 * ids: imported bounties can lack the user id. Returns how many ended.
 */
export async function refundBountiesOn({
	steamId,
	userId,
}: {
	steamId?: string | null;
	userId: ObjectId;
}): Promise<number> {
	const target: Record<string, unknown>[] = [{ targetUserId: userId }];
	if (steamId) {
		target.push({ targetSteamId: steamId });
	}
	const open = await GameBountyModel.find(
		{ $or: target, status: "open" },
		{ amountCents: 1, placerUserId: 1 }
	).lean<HeldBounty[]>();
	let ended = 0;
	for (const bounty of open) {
		// biome-ignore lint/performance/noAwaitInLoops: one bounty, one transaction
		ended += (await payBack(bounty)) ? 1 : 0;
	}
	return ended;
}
