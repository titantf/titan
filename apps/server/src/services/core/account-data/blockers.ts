// What stops a self-service account deletion until the player settles it:
// things still open that other players or a payment provider depend on.
import { hasRole } from "@hype/auth/role-rank";
import type { AccountBlocker } from "@hype/contracts/account-data";
import {
	CasinoSoloRoundModel,
	CasinoTableSeatModel,
	CasinoTableStackModel,
	ChallengeSetModel,
	CoinflipModel,
	ExchangeOrderModel,
	FactionModel,
	GiveawayModel,
	GuildModel,
	HireJobModel,
	JackpotModel,
	KEY_PAYMENT_OPEN_STATUSES,
	KeyPaymentOrderModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	MarketAuctionModel,
	MarketBuyOrderModel,
	MarketListingModel,
	MysteryboxModel,
	mongoose,
	PlayerContractModel,
	PlusSubscriptionModel,
	RhythmRoundModel,
	SponsoredQuestModel,
	TradeOfferModel,
	VoteBetModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { CHARGING_SUBSCRIPTION } from "../../commerce/staff-perk";

export interface BlockerSubject {
	role: string | null | undefined;
	userId: string;
}

/** Poker tables with coins of the player, on the table or in the pots. */
async function pokerTables(userId: mongoose.Types.ObjectId): Promise<number> {
	const [stacks, hands] = await Promise.all([
		CasinoTableStackModel.countDocuments({ userId }),
		CasinoTableSeatModel.countDocuments({
			game: "poker",
			status: "open",
			userId,
		}),
	]);
	return Math.max(stacks, hands);
}

/** Tickets and donated items of the player in the lottery that is not drawn. */
async function openLottery(userId: mongoose.Types.ObjectId): Promise<number> {
	const open = await LotteryModel.findOne(
		{ status: "open" },
		{ _id: 1 }
	).lean();
	if (!open) {
		return 0;
	}
	const mine = { lotteryId: open._id, userId };
	const [tickets, items] = await Promise.all([
		LotteryTicketModel.countDocuments(mine),
		LotteryItemModel.countDocuments({ ...mine, source: "contribution" }),
	]);
	return tickets + items;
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
		// Also one whose last payment was refused: the card is tried again.
		PlusSubscriptionModel.countDocuments({ ...CHARGING_SUBSCRIPTION, userId }),
		GuildModel.countDocuments({ ownerId: userId }),
		FactionModel.countDocuments({ ownerId: userId }),
		CoinflipModel.countDocuments({ ended: false, hostId: userId }),
		JackpotModel.countDocuments({
			ended: false,
			"participants.userId": userId,
		}),
		GiveawayModel.countDocuments({
			hostId: userId,
			status: "active",
		}).setOptions(WITH_GUILD_ONLY),
		HireJobModel.countDocuments({ busyIds: userId, open: true }),
		MarketAuctionModel.countDocuments({
			$or: [{ sellerId: userId }, { leaderId: userId }],
			status: "active",
		}),
		CasinoTableSeatModel.countDocuments({
			game: "roulette",
			status: "open",
			userId,
		}),
		CasinoTableSeatModel.countDocuments({
			game: "blackjack",
			status: "open",
			userId,
		}),
		pokerTables(userId),
		CasinoTableSeatModel.countDocuments({
			game: "bingo",
			status: "open",
			userId,
		}),
		CasinoTableSeatModel.countDocuments({
			game: "crash",
			status: "open",
			userId,
		}),
		VoteBetModel.countDocuments({ status: "open", userId }),
		SponsoredQuestModel.countDocuments({ settledAt: null, userId }),
		RhythmRoundModel.countDocuments({ status: "open", userId }),
		CasinoSoloRoundModel.countDocuments({
			game: "mines",
			status: "open",
			userId,
		}),
		PlayerContractModel.countDocuments({ authorId: userId, settledAt: null }),
		openLottery(userId),
		ChallengeSetModel.countDocuments({
			rewardsFrom: userId,
			rewardsReturnedAt: null,
		}),
		// Paid or to be paid: their refund and their delivery need the profile.
		ExchangeOrderModel.countDocuments({
			status: { $in: ["awaiting_payment", "awaiting_trade", "pending"] },
			userId,
		}),
		// By status: one that was paid late is accepted without `open`.
		KeyPaymentOrderModel.countDocuments({
			status: { $in: [...KEY_PAYMENT_OPEN_STATUSES] },
			userId,
		}),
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
		hireJobs,
		auctions,
		roulette,
		blackjack,
		poker,
		bingo,
		crash,
		voteBets,
		sponsoredQuests,
		rhythm,
		mines,
		playerContracts,
		lottery,
		eventRewards,
		exchangeOrders,
		keyOrders,
	] = counts;
	const found: AccountBlocker[] = [];
	const push = (code: AccountBlocker["code"], count = 0) => {
		if (count > 0) {
			found.push({ code, count });
		}
	};
	push("staff-role", hasRole(subject.role, "mod") ? 1 : 0);
	push("market-listings", listings);
	push("auctions", auctions);
	push("mystery-boxes", boxes);
	push("trade-offers", offers);
	push("buy-orders", buyOrders);
	push("titan-plus", plus);
	push("guild-owner", guilds);
	push("faction-owner", factions);
	push("coinflips", coinflips);
	push("jackpots", jackpots);
	push("roulette", roulette);
	push("blackjack", blackjack);
	push("poker", poker);
	push("bingo", bingo);
	push("crash", crash);
	push("vote-bets", voteBets);
	push("rhythm", rhythm);
	push("mines", mines);
	push("giveaways", giveaways);
	push("hire-jobs", hireJobs);
	push("sponsored-quests", sponsoredQuests);
	push("player-contracts", playerContracts);
	push("lottery", lottery);
	push("event-rewards", eventRewards);
	push("exchange-orders", exchangeOrders);
	push("key-orders", keyOrders);
	return found;
}
