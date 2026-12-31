// `store.use` takes a plain copy before a favourite one (titantf/titan#5274) and
// names the bonus Chemistry Set of a chest (#5277).
import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { InventoryItemModel } from "@hype/db";
import type { StoreUseResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	GIFT_CARD,
	give,
	join,
	only,
	profileOf,
	resetStore,
	STORE_MODELS,
	seedCatalog,
	seedItems,
} from "./test-kit";

const BONUS_CHEST = 7101;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

const { perMillion } = CHEMISTRY_RULES.chestDrop;
const odds = { ...perMillion };
afterEach(() => {
	Object.assign(perMillion, odds);
});

/** The result of the player using this copy. */
async function use(
	sim: Awaited<ReturnType<typeof createSimServer>>,
	inventoryId: string | undefined
) {
	const sent = sim.emit("store.use", A, { inventoryId }, { immediate: true });
	const { results } = await sim.flush();
	const result = only(results, sim, sent.seq);
	expect(result.status).toBe("applied");
	return result.result as StoreUseResult;
}

test("a favourite stays while there is another copy", async () => {
	const ids = await seedCatalog();
	const sim = await createSimServer(app);
	await join(sim, A);
	const [favourite, plain] = await give(A, ids.get(GIFT_CARD), 2);
	await InventoryItemModel.updateOne(
		{ _id: favourite },
		{ $set: { favourite: true } }
	);
	const result = await use(sim, favourite);
	expect(result.kind).toBe("giftCard");
	expect(await InventoryItemModel.exists({ _id: favourite })).not.toBeNull();
	expect(await InventoryItemModel.exists({ _id: plain })).toBeNull();
});

test("the bonus Chemistry Set of a chest is named and listed", async () => {
	const ids = await seedItems([
		{
			function: "Chest",
			legacyId: BONUS_CHEST,
			name: "Bonus Chest",
			quality: CHEMISTRY_RULES.chestDrop.chestQuality,
			type: "Chest",
		},
		{
			legacyId: 7102,
			name: "Trail: Prize",
			price: 100,
			quality: CHEMISTRY_RULES.chestDrop.chestQuality,
			type: "Trail",
		},
	]);
	Object.assign(perMillion, { Holy: 1_000_000 });
	const sim = await createSimServer(app);
	await join(sim, A);
	const [chest] = await give(A, ids.get(BONUS_CHEST));
	const { items, message } = await use(sim, chest);

	const [found, set] = items;
	expect(items).toHaveLength(2);
	expect(found?.name).toBe("Trail: Prize");
	expect(set?.type).toBe("Chemistry Set");
	expect(message).toBe(
		`You have unboxed: Trail: Prize and a bonus ${set?.name}`
	);
	const owner = await profileOf(A);
	const row = await InventoryItemModel.findById(set?.inventoryId).lean();
	expect(String(row?.userId)).toBe(String(owner?.userId));
	expect(String(row?.itemId)).toBe(String(set?.itemId));
});
