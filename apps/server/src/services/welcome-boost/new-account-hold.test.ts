// The first days of a new account with starting credits (#1716): every path
// that hands credits to another player refuses it with its date, and nothing
// is charged. Trades are in welcome-credits.test.ts, shop gifts in
// ../commerce/gift-bans.test.ts, creator codes in creator-codes.test.ts there.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	GameBountyModel,
	GameDuelModel,
	GameJackpotRoundModel,
	MarketBuyOrderModel,
	type mongoose,
	PlayerContractModel,
	ProfileModel,
	SponsoredQuestModel,
	WelcomeBoostModel,
} from "@hype/db";
import type { DuelCreateResult } from "@hype/game-contract";

import type { App } from "../../app";
import { credits, join, ok, run } from "../game/casino/casino-test-helpers";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer } from "../game/testing/sim";
import { runningAuction } from "../market/auction-test-helpers";
import { placeBid } from "../market/auctions";
import { placeBuyOrder } from "../market/buy-orders";
import { buyListing, createListing } from "../market/listings";
import {
	balanceOf,
	giveItem,
	giveStakeItems,
	makeItem,
	makeTrader,
} from "../market/market.fixtures";
import { buyMysterybox, createMysterybox } from "../market/mysteryboxes";
import { createPlayerContract } from "../player-contracts/create";
import {
	creditsOf,
	design,
	makeProfile,
	seedLaw,
} from "../player-contracts/test-helpers";
import { proposeSponsoredQuest } from "../sponsored-quests/create";
import { makeCreator, proposal, START } from "../sponsored-quests/test-helpers";
import { DAY_MS } from "./give";

const A = "76561198000004341";
const B = "76561198000004342";
const HELD = { code: "NEW_ACCOUNT_HOLD", status: 403 };
const HELD_EVENT = { code: "NEW_ACCOUNT_HOLD", status: "rejected" };

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(60_000);

beforeAll(async () => {
	app = await setupGameTests([
		"GameBounty",
		"GameDuel",
		"GameJackpotRound",
		"PlayerContract",
		"PlayerContractAuthor",
		"QuestSponsor",
		"SponsoredQuest",
		"WelcomeBoost",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** The account got starting credits and has 3 of its first 7 days left. */
const holdNew = (who: {
	steamId?: string | null;
	userId: mongoose.Types.ObjectId | string;
}) =>
	WelcomeBoostModel.create({
		creditPct: 50,
		endsAt: new Date(Date.now() + 3 * DAY_MS),
		kind: "new",
		pct: 50,
		startCents: 100_000,
		startsAt: new Date(Date.now() - 4 * DAY_MS),
		steamId: who.steamId ?? undefined,
		userId: who.userId,
	});

/** The same for a player who joined the game server. */
async function holdJoined(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }, { userId: 1 }).lean();
	if (!profile) {
		throw new Error(`no profile ${steamId}`);
	}
	await holdNew({ steamId, userId: profile.userId });
}

describe("on the game servers", () => {
	test("no jackpot deposit and no bounty, and the date is told", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await holdJoined(A);
		const deposit = await run(sim, "casino.jackpot.deposit", A, {
			amountCents: 1000,
			roundId: crypto.randomUUID(),
		});
		expect(deposit).toMatchObject({
			...HELD_EVENT,
			message: expect.stringContaining("not send or trade them until"),
		});
		expect(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 1500,
				targetSteamId: B,
			})
		).toMatchObject(HELD_EVENT);
		expect(await credits(A)).toBe(100_000);
		expect(await GameJackpotRoundModel.countDocuments()).toBe(0);
		expect(await GameBountyModel.countDocuments()).toBe(0);
	});

	test("no duel with a stake on either side, one for nothing is fine", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await holdJoined(A);
		const create = (who: string, opponentSteamId: string, stakeCents: number) =>
			run(sim, "casino.duel.create", who, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId,
				stakeCents,
			});
		expect(await create(A, B, 1000)).toMatchObject(HELD_EVENT);
		expect(await GameDuelModel.countDocuments()).toBe(0);
		const asked = ok<DuelCreateResult>(await create(B, A, 1000));
		expect(
			await run(sim, "casino.duel.accept", A, {
				challengerSteamId: B,
				choice: "tails",
				duelId: asked.duelId,
			})
		).toMatchObject(HELD_EVENT);
		expect(await credits(A)).toBe(100_000);
		// B's challenge is still open, and a player has one duel at a time.
		ok(
			await run(sim, "casino.duel.cancel", B, {
				duelId: asked.duelId,
				reason: "cancelled",
			})
		);
		ok(await create(A, B, 0));
	});
});

describe("on the Marketplace", () => {
	test("no purchase, buy order, bid or bundle; selling is fine", async () => {
		const seller = await makeTrader("seller");
		const fresh = await makeTrader("fresh", { credits: 5000 });
		await holdNew(fresh);
		const item = await makeItem(1000);
		const listing = await createListing(
			seller,
			(await giveItem(seller, item._id))._id,
			900
		);
		const bundle = await createMysterybox(seller, {
			itemIds: await giveStakeItems(seller, item._id, 3),
			message: "",
			name: "Bundle",
			priceCents: 2500,
		});
		const { id: auctionId } = await runningAuction();

		await expect(buyListing(fresh, listing.id)).rejects.toMatchObject(HELD);
		await expect(
			placeBuyOrder(fresh, { itemId: item._id, priceCents: 500, quantity: 1 })
		).rejects.toMatchObject(HELD);
		await expect(placeBid(fresh, auctionId, 100)).rejects.toMatchObject(HELD);
		await expect(buyMysterybox(fresh, bundle.id)).rejects.toMatchObject(HELD);
		expect(await balanceOf(fresh)).toMatchObject({ credits: 5000 });
		expect(await MarketBuyOrderModel.countDocuments()).toBe(0);

		const own = await giveItem(fresh, item._id);
		await createListing(fresh, own._id, 900);
	});
});

describe("paying other players for a task", () => {
	test("no Workshop contract with credits", async () => {
		await seedLaw();
		const author = await makeProfile({ credits: START * 10 });
		await holdNew(author);
		await expect(
			createPlayerContract(String(author.userId), design())
		).rejects.toMatchObject(HELD);
		expect(await creditsOf(author.userId)).toBe(START * 10);
		expect(await PlayerContractModel.countDocuments()).toBe(0);
	});

	test("no sponsored quest", async () => {
		await seedLaw();
		const sponsor = await makeCreator();
		await holdNew(sponsor);
		await expect(
			proposeSponsoredQuest(String(sponsor.userId), proposal())
		).rejects.toMatchObject(HELD);
		expect(await creditsOf(sponsor.userId)).toBe(START);
		expect(await SponsoredQuestModel.countDocuments()).toBe(0);
	});
});
