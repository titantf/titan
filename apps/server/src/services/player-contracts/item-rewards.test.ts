// Item rewards of workshop contracts (#1496): the author's copies are held
// when the contract is created, paid once per completion (also when the same
// turn-in arrives several times at once and when two players are paid at the
// same moment), and what is left goes back exactly once. Items that are not
// tradable, not owned or too few are refused and nothing is taken. Staff give
// catalogue items: nothing is held, and the staff log names them.
import "./player-jobs-on.testing";
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	BankItemModel,
	ContractOfferModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	NotificationModel,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { ContractsSectionSchema } from "@hype/game-contract";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer, type SimServer } from "../game/testing/sim";
import { payFromPot } from "../item-rewards/pot";
import { boardContracts, heldContracts } from "../progression/hub/hub-runs";
import { createPlayerContract } from "./create";
import { toLedger } from "./dto";
import { rewardItemsFor } from "./items";
import { runPlayerContractLifecycle, settleIfDone } from "./lifecycle";
import { potOf } from "./money";
import {
	approveContract,
	cancelContract,
	rejectContract,
	takeDownContract,
} from "./review";
import {
	creditsOf,
	DAY,
	design,
	expectBalanced,
	makeProfile,
	qualify,
	STAFF,
	seedLaw,
} from "./test-helpers";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

const AUTHOR = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";

const PAID_NOTE =
	/was paid \$20\.00 and 2 Rare No\d+ Party Hats from its escrow/;
// `.` for the ×: Bun writes it as \u00D7 in the regex, which Mongo refuses.
const STAFF_NOTE = /paying 2 . No\d+ Party Hat to each of 3 players/;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"BankItem",
		"ContractOffer",
		"ContractRun",
		"InventoryItem",
		"PlayerContract",
		"PlayerContractAuthor",
		"PlayerContractPayout",
		"StoreItem",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
	sim = await createSimServer(app);
});

let seq = 0;

async function storeItem(fields: Record<string, unknown> = {}): Promise<Id> {
	seq += 1;
	const [item] = await StoreItemModel.create([
		{
			name: `No${seq} Party Hat`,
			quality: "Rare",
			type: "Miscellaneous",
			...fields,
		},
	]);
	return item?._id as Id;
}

const give = (userId: Id, itemId: Id, n: number, fields: object = {}) =>
	InventoryItemModel.insertMany(
		Array.from({ length: n }, () => ({ itemId, userId, ...fields }))
	);

const owned = (userId: Id, itemId: Id) =>
	InventoryItemModel.countDocuments({ itemId, userId });

const heldFor = (pcId: Id | string) =>
	BankItemModel.countDocuments({
		deleted: false,
		"lockRef.refId": new mongoose.Types.ObjectId(String(pcId)),
		locked: true,
	});

const reward = (itemId: Id, quantity = 1) => ({
	itemId: String(itemId),
	quantity,
});

/** An author with `n` copies of a tradable item. */
async function authorWith(n: number) {
	const { userId } = await makeProfile({ credits: 100_000 });
	const itemId = await storeItem();
	await give(userId, itemId, n);
	return { itemId, userId };
}

async function codeOf(work: Promise<unknown>): Promise<string> {
	try {
		await work;
		return "ok";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
}

async function join(steamId: string) {
	sim.connect(steamId, undefined, sim.now() - 15);
	await sim.heartbeat();
	await sim.drain();
}

/** Accept the job as `steamId` and finish every task; returns the run id. */
async function finishJob(steamId: string, contractId: Id): Promise<string> {
	const offer = await ContractOfferModel.findOne({ contractId }).lean();
	sim.emit(
		"contracts.accept",
		steamId,
		{ contractId: String(contractId), offerId: String(offer?._id) },
		{ immediate: true }
	);
	await sim.flush();
	const snap = await sim.snapshot(steamId, { sections: ["contracts"] });
	const sections = snap.body?.sections as Record<string, unknown> | undefined;
	const { active } = ContractsSectionSchema.parse(sections?.contracts);
	for (const t of active?.tasks ?? []) {
		sim.counter(steamId, `contract:${active?.runId}:${t.id}`, t.goal);
	}
	sim.flushCounters(steamId);
	await sim.flush();
	return active?.runId as string;
}

/** A live job of AUTHOR that pays 2 items to each of 3 players. */
async function liveItemJob(rewardCents: number) {
	await join(AUTHOR);
	await join(B);
	await join(C);
	const authorId = await qualify({ steamId: AUTHOR }, { credits: 100_000 });
	const bId = await qualify({ steamId: B }, { days: 7, level: 5 });
	const cId = await qualify({ steamId: C }, { days: 7, level: 5 });
	const itemId = await storeItem();
	await give(authorId, itemId, 7);
	const created = await createPlayerContract(
		String(authorId),
		design({ itemRewards: [reward(itemId, 2)], rewardCents })
	);
	await approveContract(created.contract.id, STAFF, "Looks fine");
	const pc = await PlayerContractModel.findById(created.contract.id).lean();
	if (!pc) {
		throw new Error("no contract");
	}
	return { authorId, bId, cId, itemId, pc };
}

describe("holding the items", () => {
	test("creating a contract holds the copies for every player", async () => {
		const { itemId, userId } = await authorWith(7);
		const { contract } = await createPlayerContract(
			String(userId),
			design({ itemRewards: [reward(itemId, 2)], slots: 3 })
		);
		expect(await owned(userId, itemId)).toBe(1);
		expect(await heldFor(contract.id)).toBe(6);
		expect(contract.itemRewards).toMatchObject([
			{ itemId: String(itemId), quantity: 2 },
		]);
		const pc = await PlayerContractModel.findById(contract.id).lean();
		expect(pc && toLedger(pc)).toMatchObject({
			itemsHeld: 6,
			itemsPaid: 0,
			itemsReturned: 0,
		});
	});

	test("two contracts posted at once never hold the same copies", async () => {
		const { itemId, userId } = await authorWith(3);
		const post = () =>
			codeOf(
				createPlayerContract(
					String(userId),
					design({ itemRewards: [reward(itemId)], slots: 3 })
				)
			);
		const results = await Promise.all([post(), post()]);
		expect(results.sort()).toEqual(["REWARD_ITEMS_SHORT", "ok"]);
		expect(await owned(userId, itemId)).toBe(0);
		expect(await PlayerContractModel.countDocuments()).toBe(1);
	});

	test("refuses items that are not tradable, not owned or too few, and takes nothing", async () => {
		const { itemId, userId } = await authorWith(2);
		const giftCard = await storeItem({ function: "Item_Gift5" });
		await give(userId, giftCard, 3);
		const notMine = await storeItem();
		const equipped = await storeItem();
		const [worn] = await give(userId, equipped, 1);
		await LoadoutSlotModel.create({
			inventoryId: worn?._id,
			itemId: equipped,
			preset: 5,
			slot: 16,
			userId,
		});
		await give(userId, equipped, 2, { favourite: true });
		const post = (rewards: ReturnType<typeof reward>[]) =>
			codeOf(
				createPlayerContract(
					String(userId),
					design({ itemRewards: rewards, slots: 3 })
				)
			);
		expect(await post([reward(giftCard)])).toBe("REWARD_ITEM_NOT_TRADABLE");
		expect(await post([reward(notMine)])).toBe("REWARD_ITEMS_SHORT");
		expect(await post([reward(equipped)])).toBe("REWARD_ITEMS_SHORT");
		expect(await post([reward(itemId)])).toBe("REWARD_ITEMS_SHORT");
		expect(await post([reward(itemId), reward(itemId)])).toBe(
			"PLAYER_CONTRACT_INVALID"
		);
		expect(await post([reward(new mongoose.Types.ObjectId())])).toBe(
			"REWARD_ITEM_NOT_FOUND"
		);
		// The credits went back with the refused transaction.
		expect(await creditsOf(userId)).toBe(100_000);
		expect(await owned(userId, itemId)).toBe(2);
		expect(await owned(userId, giftCard)).toBe(3);
		expect(await BankItemModel.countDocuments()).toBe(0);
		expect(await PlayerContractModel.countDocuments()).toBe(0);
	});

	test("a contract without credits and without items is refused", async () => {
		const { userId } = await authorWith(0);
		expect(
			await codeOf(
				createPlayerContract(String(userId), design({ rewardCents: 0 }))
			)
		).toBe("PLAYER_CONTRACT_INVALID");
	});

	test("the picker lists the copies a player can give", async () => {
		const { itemId, userId } = await authorWith(3);
		await give(userId, itemId, 1, { favourite: true });
		await give(userId, await storeItem({ function: "Item_Gift5" }), 1);
		const list = await rewardItemsFor(String(userId), "party", null);
		expect(list.source).toBe("inventory");
		expect(list.items.map((i) => [i.id, i.available])).toEqual([
			[String(itemId), 3],
		]);
		expect(
			(await rewardItemsFor(String(userId), "nothing", null)).items
		).toEqual([]);
	});
});

describe("paying the items", () => {
	test("the same turn-in several times at once pays credits and items once", async () => {
		const { authorId, bId, itemId, pc } = await liveItemJob(2000);
		const runId = await finishJob(B, pc.contractId);
		sim.emit("contracts.turnIn", B, { runId }, { immediate: true });
		const out = await sim.flush({ concurrent: 3 });
		expect(out.responses.map((r) => r.body?.results[0]?.status).sort()).toEqual(
			["applied", "duplicate", "duplicate"]
		);
		expect(await owned(bId, itemId)).toBe(2);
		expect(await creditsOf(bId)).toBe(2000);
		expect(await heldFor(pc._id)).toBe(4);
		expect(await PlayerContractPayoutModel.countDocuments()).toBe(1);
		const after = await expectBalanced(pc._id);
		expect(toLedger(after)).toMatchObject({ itemsHeld: 4, itemsPaid: 2 });
		const note = await NotificationModel.findOne({
			recipientId: authorId,
			type: "player_contract.completed",
		}).lean();
		expect(note?.message).toMatch(PAID_NOTE);
	});

	test("two players paid at the same moment get different copies", async () => {
		const { bId, cId, itemId, pc } = await liveItemJob(2000);
		const lines = [{ itemId, quantity: 2 }];
		const pay = (steamId: string, userId: Id) =>
			withTransaction((session) =>
				payFromPot(potOf(pc._id), lines, { steamId, userId }, session)
			);
		expect(await Promise.all([pay(B, bId), pay(C, cId)])).toEqual([2, 2]);
		expect(await owned(bId, itemId)).toBe(2);
		expect(await owned(cId, itemId)).toBe(2);
		expect(await heldFor(pc._id)).toBe(2);
		// One share is left: of two more payouts only one finds its copies.
		const last = await Promise.all([pay(B, bId), pay(C, cId)]);
		expect(last.filter((n) => n === 2)).toHaveLength(1);
		expect(last.filter((n) => n === null)).toHaveLength(1);
		expect(await heldFor(pc._id)).toBe(0);
	});

	test("a contract that pays only items works from accept to settlement", async () => {
		const { authorId, bId, itemId, pc } = await liveItemJob(0);
		// The contracts page shows what it pays, on offer and once taken.
		const shown = [
			{ amount: 2, item: { id: String(itemId) }, kind: "item" as const },
		];
		const now = new Date();
		const board = await boardContracts({ level: 5, userId: bId }, now);
		expect(
			board.cards.find((c) => c.id === String(pc.contractId))
		).toMatchObject({ rewards: shown });
		const runId = await finishJob(B, pc.contractId);
		const held = await heldContracts(bId, new Date());
		expect(held.cards.find((c) => c.id === runId)).toMatchObject({
			rewards: shown,
		});
		sim.emit("contracts.turnIn", B, { runId }, { immediate: true });
		const out = await sim.flush();
		const paid = out.responses[0]?.body?.results[0];
		expect(paid?.status).toBe("applied");
		expect(await owned(bId, itemId)).toBe(2);
		expect(await creditsOf(bId)).toBe(0);
		await runPlayerContractLifecycle(new Date(Date.now() + 9 * DAY));
		// 7 copies: 2 paid, 4 back from the pot, 1 never offered.
		expect(await owned(authorId, itemId)).toBe(5);
		const after = await expectBalanced(pc._id);
		expect(toLedger(after)).toMatchObject({
			itemsHeld: 0,
			itemsPaid: 2,
			itemsReturned: 4,
		});
	});

	test("staff give catalogue items: nothing is held and the staff log names them", async () => {
		await join(AUTHOR);
		await join(B);
		const authorId = await qualify({ steamId: AUTHOR }, { credits: 100_000 });
		const bId = await qualify({ steamId: B }, { days: 7, level: 5 });
		const itemId = await storeItem();
		const giver = { actor: STAFF, isRoot: false };
		const { contract } = await createPlayerContract(
			String(authorId),
			design({ itemRewards: [reward(itemId, 2)], rewardCents: 0 }),
			new Date(),
			giver
		);
		expect(await heldFor(contract.id)).toBe(0);
		expect(await ServerLogModel.countDocuments({ message: STAFF_NOTE })).toBe(
			1
		);
		await approveContract(contract.id, STAFF, "Looks fine");
		const pc = await PlayerContractModel.findById(contract.id).lean();
		const runId = await finishJob(B, pc?.contractId as Id);
		sim.emit("contracts.turnIn", B, { runId }, { immediate: true });
		await sim.flush({ concurrent: 3 });
		expect(await owned(bId, itemId)).toBe(2);
		// One of three was paid: the end does not say that all were.
		await runPlayerContractLifecycle(new Date(Date.now() + 9 * DAY));
		const note = await NotificationModel.findOne({
			recipientId: authorId,
			type: "player_contract.settled",
		}).lean();
		expect(note?.message).toContain("Not every slot was used.");
	});
});

describe("returning what is left", () => {
	async function heldJob() {
		const { itemId, userId } = await authorWith(6);
		const { contract } = await createPlayerContract(
			String(userId),
			design({ itemRewards: [reward(itemId, 2)], slots: 3 })
		);
		expect(await owned(userId, itemId)).toBe(0);
		return { id: contract.id, itemId, userId };
	}

	test("cancel, reject and takedown give every held copy back once", async () => {
		const cancelled = await heldJob();
		const out = await cancelContract(cancelled.id, String(cancelled.userId));
		expect(out.returnedItems).toBe(6);
		expect(
			await codeOf(cancelContract(cancelled.id, String(cancelled.userId)))
		).toBe("PLAYER_CONTRACT_WRONG_STATE");
		expect(await owned(cancelled.userId, cancelled.itemId)).toBe(6);

		const rejected = await heldJob();
		expect(
			(await rejectContract(rejected.id, STAFF, "Not a fit")).returnedItems
		).toBe(6);
		expect(await owned(rejected.userId, rejected.itemId)).toBe(6);

		const down = await heldJob();
		await approveContract(down.id, STAFF, "Looks fine");
		expect(
			(await takeDownContract(down.id, STAFF, "Abusive")).returnedItems
		).toBe(6);
		expect(await owned(down.userId, down.itemId)).toBe(6);
		expect(await BankItemModel.countDocuments({ deleted: false })).toBe(0);
	});

	test("two settlements at once return the copies once", async () => {
		const { id, itemId, userId } = await heldJob();
		await approveContract(id, STAFF, "Looks fine");
		const pcId = new mongoose.Types.ObjectId(id);
		await PlayerContractModel.updateOne(
			{ _id: pcId },
			{ $set: { status: "ended" } }
		);
		const now = new Date(Date.now() + 9 * DAY);
		const settled = await Promise.all([
			settleIfDone(pcId, now),
			settleIfDone(pcId, now),
		]);
		expect(settled.filter(Boolean)).toHaveLength(1);
		expect(await owned(userId, itemId)).toBe(6);
		expect(await heldFor(id)).toBe(0);
		const note = await NotificationModel.findOne({
			recipientId: userId,
			type: "player_contract.settled",
		}).lean();
		expect(note?.message).toContain("$60.00 and 6 items went back to you");
	});
});
