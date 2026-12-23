// Bounty heads (#52): a claim with the victim's class takes their head, in
// the cosmetics of their last look as that class, frozen at the kill; the
// hunter's head count goes up once per claiming kill. The hunter gets the head
// as an item, one per kill, that can never leave them.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_casino?replicaSet=rs0 \
//      bun test src/services/game/casino/bounty-heads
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
	GamePlayerLookModel,
	InventoryItemModel,
	StoreItemModel,
} from "@hype/db";
import type { BountyClaimResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { assertNoMedals } from "../../medals/locked";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { join, ok, run } from "./casino-test-helpers";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";

const HAT = { def: 940, paint: 0x80_00_00, quality: 6 };

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"GameBounty",
		"GamePlayerLook",
		"InventoryItem",
		"StoreItem",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

describe("casino.bounty.claim heads", () => {
	test("the head is the victim's class in their last look; one per kill", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		await GamePlayerLookModel.create({
			looks: {
				heavy: { at: new Date(), items: [HAT], team: "blu" },
			},
			steamId: B,
		});
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 500,
				targetSteamId: B,
			})
		);
		ok(
			await run(sim, "casino.bounty.place", C, {
				amountCents: 500,
				targetSteamId: B,
			})
		);
		const claim = ok<BountyClaimResult>(
			await run(sim, "casino.bounty.claim", A, {
				victimClass: "heavy",
				victimSteamId: B,
				victimTeam: "red",
			})
		);
		expect(claim).toMatchObject({
			bounties: 2,
			claimedCents: 1000,
			head: true,
			heads: 1,
		});
		const rows = await GameBountyModel.find({ targetSteamId: B }).lean();
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row.head).toMatchObject({
				class: "heavy",
				items: [HAT],
				team: "red",
			});
		}

		// One item for the kill, with everything it collected.
		const items = await InventoryItemModel.find({}).lean();
		expect(items).toHaveLength(1);
		expect(items[0]?.bountyHead).toMatchObject({
			amountCents: 1000,
			claimEventId: String(rows[0]?.claimEventId),
			class: "heavy",
			items: [HAT],
			team: "red",
			victimSteamId: B,
		});
		expect(items[0]?.bountyHead?.serverId).toBeTruthy();
		const item = await StoreItemModel.findById(items[0]?.itemId).lean();
		expect(item).toMatchObject({
			isMarketable: false,
			isTradable: false,
			type: "Bounty Head",
		});
		await expect(assertNoMedals([String(item?._id)])).rejects.toThrow(
			"trophies"
		);

		// A second kill on a fresh bounty: a second head, the bare class head.
		ok(
			await run(sim, "casino.bounty.place", C, {
				amountCents: 300,
				targetSteamId: B,
			})
		);
		const again = ok<BountyClaimResult>(
			await run(sim, "casino.bounty.claim", A, {
				victimClass: "scout",
				victimSteamId: B,
				victimTeam: "blu",
			})
		);
		expect(again).toMatchObject({ head: true, heads: 2 });
		const scout = await GameBountyModel.findOne({
			"head.class": "scout",
		}).lean();
		expect(scout?.head).toMatchObject({ items: [], team: "blu" });
		expect(await InventoryItemModel.countDocuments({})).toBe(2);
	});

	test("a victim who hides their look leaves the bare class head", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await GamePlayerLookModel.create({
			hidden: true,
			looks: { spy: { at: new Date(), items: [HAT], team: "red" } },
			steamId: B,
		});
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 250,
				targetSteamId: B,
			})
		);
		ok(
			await run(sim, "casino.bounty.claim", A, {
				victimClass: "spy",
				victimSteamId: B,
			})
		);
		const item = await InventoryItemModel.findOne({}).lean();
		expect(item?.bountyHead).toMatchObject({ class: "spy", items: [] });
	});

	test("an older plugin without the class pays but takes no head", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 250,
				targetSteamId: B,
			})
		);
		const claim = ok<BountyClaimResult>(
			await run(sim, "casino.bounty.claim", A, { victimSteamId: B })
		);
		expect(claim).toMatchObject({ claimedCents: 250, head: false, heads: 0 });
		const row = await GameBountyModel.findOne({ targetSteamId: B }).lean();
		expect(row?.head).toBeUndefined();
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
	});

	test("an unknown class is refused", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 250,
				targetSteamId: B,
			})
		);
		expect(
			await run(sim, "casino.bounty.claim", A, {
				victimClass: "civilian",
				victimSteamId: B,
			})
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });
	});
});
