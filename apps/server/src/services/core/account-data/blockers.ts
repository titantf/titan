// What stops a self-service account deletion until the player settles it:
// things still open that other players or a payment provider depend on.
import { hasRole } from "@hype/auth/role-rank";
import type { AccountBlocker } from "@hype/contracts/account-data";
import {
	CoinflipModel,
	FactionModel,
	GiveawayModel,
	GuildModel,
	JackpotModel,
	MarketBuyOrderModel,
	MarketListingModel,
	MysteryboxModel,
	mongoose,
	PlusSubscriptionModel,
	TradeOfferModel,
} from "@hype/db";

export interface BlockerSubject {
	role: string | null | undefined;
	userId: string;
}

/** Each blocker with how many open things cause it; empty when none. */
export async function getBlockers(
	subject: BlockerSubject
): Promise<AccountBlocker[]> {
	const userId = new mongoose.Types.ObjectId(subject.userId);
	const counts = await Promise.all([
		MarketListingModel.countDocuments({ sellerId: userId, status: "active" }),
		MysteryboxModel.countDocuments({ sellerId: userId, status: "active" }),
		TradeOfferModel.countDocuments({
			$or: [{ senderId: userId }, { partnerId: userId }],
			status: "pending",
		}),
		MarketBuyOrderModel.countDocuments({ status: "open", userId }),
		PlusSubscriptionModel.countDocuments({
			cancelAtPeriodEnd: { $ne: true },
			revokedAt: null,
			status: "active",
			userId,
		}),
		GuildModel.countDocuments({ ownerId: userId }),
		FactionModel.countDocuments({ ownerId: userId }),
		CoinflipModel.countDocuments({ ended: false, hostId: userId }),
		JackpotModel.countDocuments({
			ended: false,
			"participants.userId": userId,
		}),
		GiveawayModel.countDocuments({ hostId: userId, status: "active" }),
	]);
	const [
		listings,
		boxes,
		offers,
		buyOrders,
		plus,
		guilds,
		factions,
		coinflips,
		jackpots,
		giveaways,
	] = counts;
	const found: AccountBlocker[] = [];
	const push = (code: AccountBlocker["code"], count = 0) => {
		if (count > 0) {
			found.push({ code, count });
		}
	};
	push("staff-role", hasRole(subject.role, "mod") ? 1 : 0);
	push("market-listings", listings);
	push("mystery-boxes", boxes);
	push("trade-offers", offers);
	push("buy-orders", buyOrders);
	push("titan-plus", plus);
	push("guild-owner", guilds);
	push("faction-owner", factions);
	push("coinflips", coinflips);
	push("jackpots", jackpots);
	push("giveaways", giveaways);
	return found;
}
