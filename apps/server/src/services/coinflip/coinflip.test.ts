// Coinflip tests (local replica set, the shared server test database). Uses
// the real casino lottery models for the house cut. A stake starts as
// inventory rows; a game holds it as locked BankItem rows.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";

import {
	BankItemModel,
	CoinflipItemModel,
	CoinflipModel,
	FoundEntryModel,
	InventoryItemModel,
	LotteryItemModel,
	LotteryModel,
	NotificationModel,
} from "@hype/db";

import { ensureOpenLottery } from "../casino/lottery";
import type { Oid, TestUser } from "../casino/test-helpers";
import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
} from "../casino/test-helpers";
import { getHistory, getLobby, verifyCoinflip } from "./coinflip-queries";
import {
	COINFLIP_EXPIRY_MS,
	cancelCoinflip,
	createCoinflip,
	expireOpenCoinflips,
	isWithinJoinRange,
	joinCoinflip,
} from "./coinflips";
import { pickHouseCut } from "./escrow";
import {
	coinflipHash,
	findTicketHolder,
	nextDrawTime,
	winningTicket,
} from "./fair";
import {
	clearInventory,
	inventoryOf,
	makeStakeItems,
} from "./stake-test-helpers";

setupTestDb("coinflip");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
});

const item = async (user: TestUser, price: number) =>
	(await makeStakeItems(user, [price]))[0] as string;

/** The held copy a coinflip pot row of that price points at. */
async function heldOfPrice(coinflipId: Oid | undefined, price: number) {
	const row = await CoinflipItemModel.findOne({ coinflipId, price }).lean();
	return row ? BankItemModel.findById(row.bankItemId).lean() : null;
}

describe("fair helpers", () => {
	test("coinflip hash uses the legacy format", () => {
		const h = coinflipHash("XqrcvCHlG0hTJ0QQ", 1, "M4ihqgCqPsDiRmW3");
		const expected = createHash("sha256")
			.update("XqrcvCHlG0hTJ0QQ-1-M4ihqgCqPsDiRmW3")
			.digest("hex");
		expect(h).toBe(expected);
	});

	test("winning ticket is exact truncation in cents", () => {
		expect(winningTicket(153_814, "0.53639019466937")).toBe(
			Math.floor((153_814 * 53_639_019_466_937) / 1e14)
		);
		expect(winningTicket(100, "0.9999999999999999")).toBe(99);
		expect(winningTicket(100, "0")).toBe(0);
	});

	test("ticket ranges follow deposit order", () => {
		const ps = [{ deposit: 100 }, { deposit: 50 }, { deposit: 25 }];
		expect(findTicketHolder(ps, 0)).toBe(0);
		expect(findTicketHolder(ps, 100)).toBe(0);
		expect(findTicketHolder(ps, 101)).toBe(1);
		expect(findTicketHolder(ps, 150)).toBe(1);
		expect(findTicketHolder(ps, 151)).toBe(2);
		expect(findTicketHolder(ps, 176)).toBe(-1);
	});

	test("join range is ±3%", () => {
		expect(isWithinJoinRange(1000, 970)).toBe(true);
		expect(isWithinJoinRange(1000, 1030)).toBe(true);
		expect(isWithinJoinRange(1000, 969)).toBe(false);
		expect(isWithinJoinRange(1000, 1031)).toBe(false);
	});

	test("next draw = next half hour + 60s", () => {
		const t = new Date("2026-01-01T10:12:00Z");
		expect(nextDrawTime(t).toISOString()).toBe("2026-01-01T10:31:00.000Z");
	});

	test("house cut = most expensive item worth ≤ 10% of the pot", () => {
		const items = [
			{ price: 50 },
			{ price: 200 },
			{ price: 201 },
			{ price: 1500 },
		];
		expect(pickHouseCut(items, 2000)?.price).toBe(200);
		expect(pickHouseCut([{ price: 500 }], 1000)).toBeNull();
	});
});

describe("coinflip", () => {
	test("create → join pays the winner and pools the house cut into the lottery", async () => {
		const lottery = await ensureOpenLottery();
		const host = await makeUser({}, "Host");
		const joiner = await makeUser({}, "Joiner");
		const h1 = await item(host, 800);
		const h2 = await item(host, 200);
		const j1 = await item(joiner, 1000);

		const created = await createCoinflip(host, 1, [h1, h2, h1]);
		expect(created.hostSum).toBe(1000);
		// The stake left the inventory and is held by the flip.
		expect(
			await InventoryItemModel.countDocuments({ _id: { $in: [h1, h2] } })
		).toBe(0);
		const held = await BankItemModel.find({
			deleted: false,
			locked: true,
			"lockRef.refType": "Coinflip",
		}).lean();
		expect(held).toHaveLength(2);
		expect(held.every((b) => String(b.userId) === host.id)).toBe(true);

		const result = await joinCoinflip(joiner, created.number, [j1]);
		const winner = result.won ? joiner : host;
		const loser = result.won ? host : joiner;
		const cf = await CoinflipModel.findOne({ number: created.number })
			.select("+win")
			.lean();
		expect(cf?.ended).toBe(true);
		expect(String(cf?.winnerId)).toBe(String(winner.userId));
		expect(cf?.houseCut?.price).toBe(200);
		expect(String(cf?.houseCut?.lotteryId)).toBe(String(lottery._id));

		// The whole pot but the house cut is in the winner's inventory.
		const pot = await CoinflipItemModel.find({ coinflipId: cf?._id }).lean();
		expect(pot).toHaveLength(3);
		const paid = pot.filter((p) => p.price !== 200);
		const won = await inventoryOf(winner);
		expect(won.map((r) => String(r.itemId)).sort()).toEqual(
			paid.map((p) => String(p.storeItemId)).sort()
		);
		expect(await inventoryOf(loser)).toHaveLength(0);
		const closed = await BankItemModel.find({
			_id: { $in: paid.map((p) => p.bankItemId) },
		}).lean();
		expect(closed.every((b) => b.deleted && !b.locked)).toBe(true);
		// The loser's item reached the winner's found-items inbox; their own did not.
		expect(
			await FoundEntryModel.countDocuments({ userId: winner.userId })
		).toBe(1);

		const cut = await heldOfPrice(cf?._id, 200);
		expect(cut?.locked).toBe(true);
		expect(cut?.lockRef?.refType).toBe("Lottery");
		expect((await LotteryModel.findById(lottery._id).lean())?.pot).toBe(200);
		const pooled = await LotteryItemModel.findOne({
			bankItemId: cut?._id,
		}).lean();
		expect(pooled?.source).toBe("coinflip");
		expect(String(pooled?.userId)).toBe(joiner.id);

		const notes = await NotificationModel.find({
			title: `Coinflip #${created.number}`,
		}).lean();
		expect(notes).toHaveLength(2);
		expect((await verifyCoinflip(cf?.hash ?? ""))?.matches).toBe(true);
		const history = await getHistory(undefined, 10);
		expect(history.items.map((h) => h.number)).toEqual([created.number]);
		expect(history.nextCursor).toBeNull();
	});

	test("house cut opens a lottery when none is running (winner never gets the house share)", async () => {
		const host = await makeUser();
		const joiner = await makeUser();
		const created = await createCoinflip(host, 2, [
			await item(host, 900),
			await item(host, 100),
		]);
		await joinCoinflip(joiner, created.number, [await item(joiner, 1000)]);
		const open = await LotteryModel.findOne({ status: "open" }).lean();
		expect(open?.pot).toBe(100);
		const cf = await CoinflipModel.findOne({ number: created.number }).lean();
		expect((await heldOfPrice(cf?._id, 100))?.lockRef?.refType).toBe("Lottery");
	});

	test("a joiner's retry gets its own result, not ENDED (chaos-01)", async () => {
		await ensureOpenLottery();
		const host = await makeUser({}, "Host");
		const joiner = await makeUser({}, "Joiner");
		const other = await makeUser({}, "Other");
		const created = await createCoinflip(host, 1, [await item(host, 1000)]);
		const j1 = await item(joiner, 1000);
		const first = await joinCoinflip(joiner, created.number, [j1]);
		const again = await joinCoinflip(joiner, created.number, [j1]);
		expect(again).toEqual(first);
		expect(
			await codeOf(
				joinCoinflip(other, created.number, [await item(other, 1000)])
			)
		).toBe("ENDED");
	});

	test("rejects out-of-range, own and foreign joins", async () => {
		const host = await makeUser();
		const other = await makeUser();
		const created = await createCoinflip(host, 2, [await item(host, 1000)]);
		const tooMuch = await item(other, 1031);
		expect(await codeOf(joinCoinflip(other, created.number, [tooMuch]))).toBe(
			"RANGE"
		);
		// A refused join leaves the stake in the inventory.
		expect(await InventoryItemModel.exists({ _id: tooMuch })).not.toBeNull();
		expect(
			await codeOf(joinCoinflip(host, created.number, [await item(host, 1000)]))
		).toBe("OWN");
		expect(await codeOf(joinCoinflip(other, created.number, []))).toBe("MIN");
		const notMine = await item(host, 1000);
		expect(await codeOf(joinCoinflip(other, created.number, [notMine]))).toBe(
			"ITEM_UNAVAILABLE"
		);
	});

	test("concurrent joins: exactly one succeeds", async () => {
		const host = await makeUser();
		const created = await createCoinflip(host, 1, [await item(host, 500)]);
		const joiners = await Promise.all(
			Array.from({ length: 8 }, () => makeUser())
		);
		const items = await Promise.all(joiners.map((j) => item(j, 500)));
		const results = await Promise.all(
			joiners.map((j, i) =>
				codeOf(joinCoinflip(j, created.number, [items[i] as string]))
			)
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(results.filter((r) => r !== "OK").every((r) => r === "ENDED")).toBe(
			true
		);
		expect(await BankItemModel.countDocuments({ locked: true })).toBe(0);
		// The joiners who lost the race keep their items in the inventory.
		const refused = items.filter((_, i) => results[i] !== "OK");
		expect(
			await InventoryItemModel.countDocuments({ _id: { $in: refused } })
		).toBe(refused.length);
	});

	test("concurrent creates with the same item: exactly one succeeds", async () => {
		const host = await makeUser();
		const shared = await item(host, 300);
		const results = await Promise.all(
			Array.from({ length: 6 }, (_, i) =>
				codeOf(createCoinflip(host, i % 2 === 0 ? 1 : 2, [shared]))
			)
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(await CoinflipModel.countDocuments({ hostId: host.userId })).toBe(1);
	});

	test("numbers continue after imported legacy flips", async () => {
		const host = await makeUser();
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
		const created = await createCoinflip(host, 1, [await item(host, 10)]);
		expect(created.number).toBe(901);
	});
});

describe("cancel + expiry", () => {
	test("host cancels an unjoined flip: items return, flip disappears", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [300, 200]);
		const created = await createCoinflip(host, 1, items);
		const other = await makeUser();
		expect(await codeOf(cancelCoinflip(other, created.number))).toBe(
			"NOT_HOST"
		);
		const res = await cancelCoinflip(host, created.number);
		expect(res.returned).toBe(2);
		// Back in the host's inventory, under the rows they had before.
		const back = await InventoryItemModel.find({ _id: { $in: items } }).lean();
		expect(back).toHaveLength(2);
		expect(back.every((r) => String(r.userId) === host.id)).toBe(true);
		expect(
			await BankItemModel.countDocuments({ deleted: false, locked: true })
		).toBe(0);
		expect(await CoinflipModel.countDocuments({ number: created.number })).toBe(
			0
		);
		expect(await CoinflipItemModel.countDocuments({})).toBe(0);
		expect(await codeOf(cancelCoinflip(host, created.number))).toBe(
			"NOT_FOUND"
		);
	});

	test("cancel vs join race: exactly one wins and no item is lost", async () => {
		const host = await makeUser();
		const hostItem = await item(host, 500);
		const created = await createCoinflip(host, 1, [hostItem]);
		const joiner = await makeUser();
		const joinItem = await item(joiner, 500);
		const [cancel, join] = await Promise.all([
			codeOf(cancelCoinflip(host, created.number)),
			codeOf(joinCoinflip(joiner, created.number, [joinItem])),
		]);
		expect([cancel, join].filter((r) => r === "OK")).toHaveLength(1);
		expect(
			await BankItemModel.countDocuments({ deleted: false, locked: true })
		).toBe(0);
		if (cancel === "OK") {
			expect(join).toBe("NOT_FOUND");
			const back = await InventoryItemModel.find({
				_id: { $in: [hostItem, joinItem] },
			}).lean();
			expect(back.map((r) => String(r.userId)).sort()).toEqual(
				[host.id, joiner.id].sort()
			);
		} else {
			expect(cancel).toBe("ENDED");
			// Both items are in the winner's inventory now.
			const both = [
				...(await inventoryOf(host)),
				...(await inventoryOf(joiner)),
			];
			expect(both).toHaveLength(2);
		}
	});

	test("expiry job cancels flips older than the window only", async () => {
		const host = await makeUser();
		const old = await createCoinflip(host, 1, [await item(host, 100)]);
		const fresh = await createCoinflip(host, 2, [await item(host, 100)]);
		await CoinflipModel.updateOne(
			{ number: old.number },
			{ $set: { createdAt: new Date(Date.now() - COINFLIP_EXPIRY_MS - 1000) } }
		);
		expect(await expireOpenCoinflips()).toEqual({ expired: 1 });
		expect(await CoinflipModel.exists({ number: old.number })).toBeNull();
		expect(await CoinflipModel.exists({ number: fresh.number })).not.toBeNull();
		expect(
			await BankItemModel.countDocuments({ deleted: false, locked: true })
		).toBe(1);
		expect(await inventoryOf(host)).toHaveLength(1);
	});
});

describe("lobby micro-cache", () => {
	test("concurrent polls share one computation; writes invalidate it", async () => {
		const host = await makeUser({}, "Host");
		const first = await createCoinflip(host, 1, [await item(host, 1000)]);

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
		const second = await createCoinflip(host, 2, [await item(host, 2000)]);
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
