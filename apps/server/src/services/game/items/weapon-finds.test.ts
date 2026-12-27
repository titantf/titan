// `items.weapon.find` (#1838): a block of active play rolls for a weapon with
// random stats. The site decides everything: the chance, the daily cap and the
// length of a block; a repeated report never rolls again.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	FoundEntryModel,
	InventoryItemModel,
	RANDOM_WEAPON_SETTINGS_KEY,
	RandomWeaponFindModel,
	RandomWeaponSettingsModel,
} from "@hype/db";
import { itemsWeaponFind } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004322";
const BLOCK = 600;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const saveFinds = (finds: Record<string, unknown>) =>
	RandomWeaponSettingsModel.create({
		key: RANDOM_WEAPON_SETTINGS_KEY,
		settings: { finds },
	});

async function connected(tags: string[] = []): Promise<SimServer> {
	const sim = await createSimServer(app, { tags });
	sim.connect(A);
	await sim.flush();
	return sim;
}

const report = (sim: SimServer, seconds = BLOCK) =>
	sim.emit("items.weapon.find", A, {
		classType: 3,
		gamemode: "payload",
		map: "pl_upward",
		seconds,
	});

async function find(sim: SimServer, options = {}) {
	const row = report(sim);
	const { results } = await sim.flush(options);
	const res = results.get(sim.eventId(row.seq));
	return itemsWeaponFind.result.parse(res?.result);
}

/** The last block was rolled `seconds` ago. */
const lastBlock = (seconds: number, fields: Record<string, unknown> = {}) =>
	RandomWeaponFindModel.updateOne(
		{},
		{ $set: { blockAt: new Date(Date.now() - seconds * 1000), ...fields } }
	);

const copies = () =>
	InventoryItemModel.find({ "weapon.source": "find" }).lean();

describe("items.weapon.find", () => {
	test("a hit is a kept weapon in the inventory and in the drops feed", async () => {
		await saveFinds({ chancePct: 100 });
		const result = await find(await connected());
		expect(result).toMatchObject({
			left: 4,
			outcome: "found",
			waitSeconds: BLOCK,
		});
		const [copy, ...more] = await copies();
		expect(more).toHaveLength(0);
		expect(String(copy?._id)).toBe(result.inventoryId);
		expect(copy?.weapon?.title).toBe(result.name);
		expect(copy?.weapon?.rolls).toHaveLength(result.stats.length);
		expect(copy?.weapon?.from?.map).toBe("pl_upward");
		const entry = await FoundEntryModel.findOne({
			"ref.id": result.inventoryId,
		}).lean();
		expect(entry).toMatchObject({ method: "drop", seenOn: "game" });
	});

	test("an Exotic turns into a robot, which the chat line names", async () => {
		const tiers = { base: 0, exotic: 100, mythic: 0 };
		await saveFinds({ chancePct: 100, tiers });
		const result = await find(await connected());
		const [copy] = await copies();
		expect(result.robot).toBeTruthy();
		expect(copy?.weapon?.robot).toMatchObject({ name: result.robot });
		expect(copy?.weapon?.robot?.model).toStartWith("models/bots/");
	});

	test("a report sent twice, or at the same time, rolls once", async () => {
		await saveFinds({ chancePct: 100 });
		const sim = await connected();
		report(sim);
		await sim.flush({ dropResponse: true });
		await sim.flush({ concurrent: 3 });
		expect(await copies()).toHaveLength(1);
		expect((await RandomWeaponFindModel.findOne().lean())?.found).toBe(1);
	});

	test("a miss gives nothing and uses the block up", async () => {
		await saveFinds({ chancePct: 0 });
		const sim = await connected();
		expect(await find(sim)).toMatchObject({ left: 5, outcome: "nothing" });
		expect(await find(sim)).toMatchObject({ outcome: "early" });
		expect(await copies()).toHaveLength(0);
	});

	test("five a day, and the next day starts again", async () => {
		await saveFinds({ chancePct: 100 });
		const sim = await connected();
		await find(sim);
		await lastBlock(BLOCK, { found: 5 });
		expect(await find(sim)).toMatchObject({ left: 0, outcome: "cap" });
		expect(await copies()).toHaveLength(1);
	});

	test("the finds of another day do not count", async () => {
		await saveFinds({ chancePct: 100 });
		const sim = await connected();
		await find(sim);
		await lastBlock(BLOCK, { day: "2020-01-01", found: 5 });
		expect(await find(sim)).toMatchObject({ left: 4, outcome: "found" });
	});

	test("too little active play is early and uses nothing up", async () => {
		await saveFinds({ chancePct: 100 });
		const sim = await connected();
		const row = report(sim, 200);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.result).toMatchObject({
			outcome: "early",
			waitSeconds: 400,
		});
		expect(await RandomWeaponFindModel.countDocuments()).toBe(0);
		expect(await find(sim)).toMatchObject({ outcome: "found" });
	});

	test("switched off, and on an idle server, nothing is found", async () => {
		await saveFinds({ chancePct: 100, enabled: false });
		expect(await find(await connected())).toMatchObject({ outcome: "off" });
		await RandomWeaponSettingsModel.deleteMany({});
		await saveFinds({ chancePct: 100 });
		expect(await find(await connected(["idle"]))).toMatchObject({
			outcome: "off",
		});
		expect(await copies()).toHaveLength(0);
	});
});
