// Coinflip tests (local replica set, the shared server test database). Both
// sides put in the same number of Lucky Coins and the winner gets all of
// them; every test checks that no coin is made or lost.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";

import {
	CoinflipModel,
	FoundEntryModel,
	InventoryItemModel,
	LedgerEntryModel,
	LotteryModel,
	NotificationModel,
	PostModel,
} from "@hype/db";

import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "../casino/test-helpers";
import { failOnCall } from "../market/testing/failpoint";
import { getHistory, getLobby, verifyCoinflip } from "./coinflip-queries";
import {
	COINFLIP_EXPIRY_MS,
	cancelCoinflip,
	createCoinflip,
	expireOpenCoinflips,
	joinCoinflip,
} from "./coinflips";
import {
	coinflipHash,
	findTicketHolder,
	nextDrawTime,
	roundTickets,
	ticketRanges,
	winningTicket,
} from "./fair";
import {
	clearInventory,
	inventoryOf,
	makeStakeItems,
	openItemFlip,
} from "./stake-test-helpers";

setupTestDb("coinflip");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
});

const player = (luckycoins = 1000, name?: string) =>
	makeUser({ luckycoins }, name);

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

const reasonsOf = async (user: TestUser) =>
	(
		await LedgerEntryModel.find({ userId: user.userId }).sort({ _id: 1 }).lean()
	).map(({ delta, reason }) => [reason, delta]);

describe("fair helpers", () => {
	test("coinflip hash uses the legacy format", () => {
		const h = coinflipHash("XqrcvCHlG0hTJ0QQ", 1, "M4ihqgCqPsDiRmW3");
		const expected = createHash("sha256")
			.update("XqrcvCHlG0hTJ0QQ-1-M4ihqgCqPsDiRmW3")
			.digest("hex");
		expect(h).toBe(expected);
	});

	test("one ticket for each coin: the chance is exactly the share", () => {
		const round = {
			coins: 4,
			participants: [{ coins: 1 }, { coins: 3 }],
			sum: 0,
		};
		const tickets = roundTickets(round);
		expect(ticketRanges(tickets)).toEqual([
			{ from: 1, to: 1 },
			{ from: 2, to: 4 },
		]);
		const winners = ["0", "0.2499999999999999", "0.25", "0.9999999999999999"];
		expect(winners.map((f) => winningTicket(tickets, f))).toEqual([1, 1, 2, 4]);
		expect([1, 2, 4, 5].map((t) => findTicketHolder(tickets, t))).toEqual([
			0, 1, 1, -1,
		]);
	});

	test("a round of items from before keeps its cents, numbered from 0", () => {
		const round = {
			participants: [{ deposit: 100 }, { deposit: 50 }, { deposit: 25 }],
			sum: 175,
		};
		const tickets = roundTickets(round);
		expect(winningTicket(tickets, "0")).toBe(0);
		expect(
			[0, 100, 101, 150, 151, 176].map((t) => findTicketHolder(tickets, t))
		).toEqual([0, 0, 1, 1, 2, -1]);
		expect(
			winningTicket({ first: 0, total: 153_814 }, "0.53639019466937")
		).toBe(Math.floor((153_814 * 53_639_019_466_937) / 1e14));
	});

	test("next draw = next half hour + 60s", () => {
		const t = new Date("2026-01-01T10:12:00Z");
		expect(nextDrawTime(t).toISOString()).toBe("2026-01-01T10:31:00.000Z");
	});
});

describe("coinflip", () => {
	test("create, join: the winner gets both stakes and the house nothing", async () => {
		const host = await player(1000, "Host");
		const joiner = await player(1000, "Joiner");
		const created = await createCoinflip(host, 1, 400);
		expect(created.coins).toBe(400);
		expect(await coinsOf(host)).toBe(600);

		const result = await joinCoinflip(joiner, created.number, 400);
		const [winner, loser] = result.won ? [joiner, host] : [host, joiner];
		expect(await coinsOf(winner)).toBe(1400);
		expect(await coinsOf(loser)).toBe(600);
		expect(await reasonsOf(winner)).toEqual([
			["casino.coinflip.stake", -400],
			["casino.coinflip.won", 800],
		]);
		expect(await reasonsOf(loser)).toEqual([["casino.coinflip.stake", -400]]);
		// Nothing but Lucky Coins moved: no credits, items or lottery pot.
		expect(
			await LedgerEntryModel.countDocuments({
				currency: { $ne: "luckycoins" },
			})
		).toBe(0);
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
		expect(await FoundEntryModel.countDocuments({})).toBe(0);
		expect(await LotteryModel.countDocuments({})).toBe(0);

		const cf = await CoinflipModel.findOne({ number: created.number }).lean();
		expect(cf?.ended).toBe(true);
		expect(String(cf?.winnerId)).toBe(winner.id);
		const notes = await NotificationModel.find({
			title: `Coinflip #${created.number}`,
		}).lean();
		expect(notes.map((n) => n.message).sort()).toEqual(
			[
				`You lost 400 Lucky Coins to ${winner.name}.`,
				`You won 400 Lucky Coins from ${loser.name}.`,
			].sort()
		);
		expect((await verifyCoinflip(cf?.hash ?? ""))?.matches).toBe(true);
		const history = await getHistory(undefined, 10);
		expect(history.items.map((h) => [h.number, h.coins])).toEqual([
			[created.number, 400],
		]);
		expect(history.nextCursor).toBeNull();
	});

	test("a joiner's retry gets its own result and pays once (chaos-01)", async () => {
		const host = await player();
		const joiner = await player();
		const { number } = await createCoinflip(host, 1, 100);
		const first = await joinCoinflip(joiner, number, 100);
		const after = await coinsOf(joiner);
		expect(await joinCoinflip(joiner, number, 100)).toEqual(first);
		expect(await coinsOf(joiner)).toBe(after);
		expect(await codeOf(joinCoinflip(await player(), number, 100))).toBe(
			"ENDED"
		);
	});

	test("a refused create or join takes nothing", async () => {
		const host = await player();
		const poor = await player(99);
		expect(await codeOf(createCoinflip(poor, 1, 100))).toBe("INSUFFICIENT");
		expect(await CoinflipModel.countDocuments({})).toBe(0);
		const { number } = await createCoinflip(host, 2, 100);
		expect(await codeOf(joinCoinflip(poor, number, 100))).toBe("INSUFFICIENT");
		// Another amount than the host's, whatever the page showed.
		expect(await codeOf(joinCoinflip(poor, number, 99))).toBe("STAKE_CHANGED");
		expect(await codeOf(joinCoinflip(host, number, 100))).toBe("OWN");
		expect(await codeOf(joinCoinflip(poor, number + 1, 99))).toBe("NOT_FOUND");
		expect(await coinsOf(poor)).toBe(99);
		expect(await coinsOf(host)).toBe(900);
		expect((await getLobby()).open.map((f) => f.number)).toEqual([number]);
	});

	test("a flip made with items takes no joiner", async () => {
		const host = await player();
		const joiner = await player();
		const number = await openItemFlip(
			host,
			1,
			await makeStakeItems(host, [500])
		);
		expect(await codeOf(joinCoinflip(joiner, number, 500))).toBe("CLOSED");
		expect(await coinsOf(joiner)).toBe(1000);
	});

	test("concurrent joins: exactly one pays and one flip is won", async () => {
		const host = await player();
		const { number } = await createCoinflip(host, 1, 500);
		const joiners = await Promise.all(
			Array.from({ length: 8 }, () => player())
		);
		const results = await Promise.all(
			joiners.map((j) => codeOf(joinCoinflip(j, number, 500)))
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(results.filter((r) => r === "ENDED")).toHaveLength(7);
		const balances = await Promise.all([host, ...joiners].map(coinsOf));
		expect(balances.reduce<number>((n, c) => n + (c ?? 0), 0)).toBe(9000);
		expect(balances.filter((c) => c !== 1000).sort()).toEqual([1500, 500]);
	});

	test("concurrent creates with coins for one: exactly one succeeds", async () => {
		const host = await player(300);
		const results = await Promise.all(
			Array.from({ length: 6 }, (_, i) =>
				codeOf(createCoinflip(host, i % 2 === 0 ? 1 : 2, 300))
			)
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(results.filter((r) => r === "INSUFFICIENT")).toHaveLength(5);
		expect(await CoinflipModel.countDocuments({ hostId: host.userId })).toBe(1);
		expect(await coinsOf(host)).toBe(0);
	});

	test("numbers continue after imported legacy flips", async () => {
		const host = await player();
		await CoinflipModel.create({
			ended: true,
			hash: "h",
			hostId: host.userId,
			hostSide: 1,
			legacyId: 900,
			number: 900,
			participantSide: 2,
			publicSeed: "p",
			serverSeed: "s",
			win: 1,
		});
		expect((await createCoinflip(host, 1, 10)).number).toBe(901);
	});
});

describe("cancel + expiry", () => {
	test("the host gets the coins back once and the flip disappears", async () => {
		const host = await player();
		const { number } = await createCoinflip(host, 1, 300);
		expect(await codeOf(cancelCoinflip(await player(), number))).toBe(
			"NOT_HOST"
		);
		const [one, two] = await Promise.all([
			codeOf(cancelCoinflip(host, number)),
			codeOf(cancelCoinflip(host, number)),
		]);
		expect([one, two].filter((r) => r === "OK")).toHaveLength(1);
		expect(await coinsOf(host)).toBe(1000);
		expect(await reasonsOf(host)).toEqual([
			["casino.coinflip.stake", -300],
			["casino.coinflip.returned", 300],
		]);
		expect(await CoinflipModel.countDocuments({ number })).toBe(0);
		expect(await codeOf(cancelCoinflip(host, number))).toBe("NOT_FOUND");
	});

	test("cancel vs join race: exactly one wins and no coin is lost", async () => {
		const host = await player();
		const joiner = await player();
		const { number } = await createCoinflip(host, 1, 500);
		const [cancel, join] = await Promise.all([
			codeOf(cancelCoinflip(host, number)),
			codeOf(joinCoinflip(joiner, number, 500)),
		]);
		expect([cancel, join].filter((r) => r === "OK")).toHaveLength(1);
		const balances = [await coinsOf(host), await coinsOf(joiner)].sort();
		if (cancel === "OK") {
			expect(join).toBe("NOT_FOUND");
			expect(balances).toEqual([1000, 1000]);
		} else {
			expect(cancel).toBe("ENDED");
			expect(balances).toEqual([1500, 500]);
		}
	});

	test("the expiry job cancels flips older than the window only", async () => {
		const host = await player();
		const old = await createCoinflip(host, 1, 100);
		const fresh = await createCoinflip(host, 2, 200);
		const items = await makeStakeItems(host, [500]);
		const withItems = await openItemFlip(host, 1, items);
		await CoinflipModel.updateMany(
			{ number: { $in: [old.number, withItems] } },
			{ $set: { createdAt: new Date(Date.now() - COINFLIP_EXPIRY_MS - 1000) } }
		);
		expect(await expireOpenCoinflips()).toEqual({ expired: 2 });
		const left = await CoinflipModel.find({}).lean();
		expect(left.map((f) => f.number)).toEqual([fresh.number]);
		expect(await coinsOf(host)).toBe(800);
		expect((await inventoryOf(host)).map((r) => String(r._id))).toEqual(items);
	});

	test("a flip that cannot be cancelled does not keep back the coins of the next (#4030)", async () => {
		const [first, second] = [await player(), await player()];
		await createCoinflip(first, 1, 100);
		await createCoinflip(second, 1, 100);
		await CoinflipModel.updateMany(
			{},
			{ $set: { createdAt: new Date(Date.now() - COINFLIP_EXPIRY_MS - 1000) } }
		);
		const armed = failOnCall(LedgerEntryModel, "insertMany");
		try {
			await expect(expireOpenCoinflips()).rejects.toThrow(
				"1 coinflips could not be cancelled"
			);
		} finally {
			armed.restore();
		}
		expect(await coinsOf(first)).toBe(900);
		expect(await coinsOf(second)).toBe(1000);
		expect(await expireOpenCoinflips()).toEqual({ expired: 1 });
		expect(await coinsOf(first)).toBe(1000);
		expect(await coinsOf(second)).toBe(1000);
	});
});

test("the lobby says how many comments a flip's page has", async () => {
	const host = await player();
	const talked = await createCoinflip(host, 1, 100);
	await PostModel.create({
		authorId: host.userId,
		commentCount: 3,
		kind: "page",
		pageId: String(talked.number),
		pageType: "coinflip",
	});
	const quiet = await createCoinflip(host, 2, 200);
	expect(
		(await getLobby()).open.map((f) => [f.number, f.coins, f.commentCount])
	).toEqual([
		[quiet.number, 200, 0],
		[talked.number, 100, 3],
	]);
});

describe("lobby micro-cache", () => {
	test("concurrent polls share one computation; writes invalidate it", async () => {
		const host = await player();
		const first = await createCoinflip(host, 1, 100);

		// Viewer-independent payload: the same object for parallel pollers.
		const [a, b] = await Promise.all([getLobby(), getLobby()]);
		expect(a).toBe(b);
		expect(a.open.map((f) => f.number)).toEqual([first.number]);

		// Within the TTL the next poll does not touch the database…
		const spy = spyOn(CoinflipModel, "find");
		expect(await getLobby()).toBe(a);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();

		// …but every service write drops the cache: the creator sees their flip.
		const second = await createCoinflip(host, 2, 200);
		const after = await getLobby();
		expect(after).not.toBe(a);
		expect(after.open.map((f) => f.number)).toEqual([
			second.number,
			first.number,
		]);

		await cancelCoinflip(host, second.number);
		expect((await getLobby()).open.map((f) => f.number)).toEqual([
			first.number,
		]);
	});
});
