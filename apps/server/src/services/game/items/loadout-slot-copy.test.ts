// One loadout slot for other classes and presets, end to end (#7004): the
// website copies what a slot holds or takes it off, the game gets it, and Undo
// puts back that slot alone.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { loadoutLayer, type PresetUndo } from "@hype/contracts/loadout-presets";
import {
	GameLoadoutRollModel,
	LoadoutPresetsModel,
	LoadoutSlotModel,
} from "@hype/db";
import { LOADOUT_SLOTS, LoadoutSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { give, profileOf, sectionOf, storeItem } from "./items.fixtures";

const A = "76561198000004329";
const SCOUT = 1;
const MEDIC = 5;
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const TRAIL = LOADOUT_SLOTS.trail?.id ?? 0;
const DYE = LOADOUT_SLOTS.chatdye?.id ?? 0;
const TAG = LOADOUT_SLOTS.nametag?.id ?? 0;
const TAG_AFTER = LOADOUT_SLOTS.nametagpost?.id ?? 0;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"GameLoadoutRoll",
		"LoadoutPresets",
		"LoadoutSlot",
		"LoadoutUndo",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** The website as the player the sim created. */
async function website() {
	const { auth } = await import("../../../services");
	const { ENV } = await import("../../../env.server");
	const profile = await profileOf(A);
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(
		String(profile?.userId)
	);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return async <T = PresetUndo>(
		method: string,
		path: string,
		body?: unknown,
		status = 200
	): Promise<T> => {
		const res = await app.request(`/api/inventory/loadout${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				...(body === undefined ? {} : { "content-type": "application/json" }),
				cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
				origin: new URL(ENV.BETTER_AUTH_URL).origin,
			},
			method,
		});
		const json = await res.json();
		expect({ json, status: res.status }).toMatchObject({ status });
		return json as T;
	};
}

async function setup() {
	const sim = await createSimServer(app);
	sim.connect(A, "Player", sim.now());
	await sim.flush();
	return { call: await website(), sim };
}

const own = async (name: string, type = "Chat Dye", favourite = false) =>
	await give(A, (await storeItem({ name, type }))._id, { favourite });

const inGame = async (sim: SimServer) =>
	LoadoutSectionSchema.parse(
		sectionOf(await sim.snapshot(A, { sections: ["loadout"] }), "loadout")
	);

/** "<layer>:<slot>" to the copy in it, of everything that is saved. */
async function saved(): Promise<Record<string, string>> {
	const rows = await LoadoutSlotModel.find({}).lean();
	return Object.fromEntries(
		rows
			.map((row): [string, string] => [
				`${row.preset}:${row.slot}`,
				row.itemId ? String(row.inventoryId) : "random",
			])
			.sort(([a], [b]) => a.localeCompare(b))
	);
}

const perClass = async (preset: number) =>
	(await LoadoutPresetsModel.findOne({}).lean())?.presets?.find(
		({ id }) => id === preset
	)?.perClass ?? false;

const medic = loadoutLayer(0, MEDIC);
const scout = loadoutLayer(0, SCOUT);

describe("use on other classes", () => {
	test("gives the chosen classes the item and leaves the others", async () => {
		const { call, sim } = await setup();
		const [red, blue] = [await own("Red"), await own("Blue")];
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/0/${DYE}`, { inventoryId: blue });
		await call("PUT", `/${medic}/${DYE}`, { inventoryId: red });
		const body = { classes: [SCOUT], from: medic, presets: [0], slot: DYE };
		const { undoId } = await call("POST", "/presets/slot", body);
		expect(await saved()).toEqual({
			[`0:${DYE}`]: blue,
			[`${medic}:${DYE}`]: red,
			[`${scout}:${DYE}`]: red,
		});
		const section = await inGame(sim);
		expect(section.classes?.["1"]?.chatdye?.name).toBe("Red");
		expect(section.slots.chatdye?.name).toBe("Blue");
		await call("POST", "/presets/slot", body, 409);

		// What was changed in another slot since stays after Undo.
		const trail = await own("Comet", "Trail");
		await call("PUT", `/${scout}/${TRAIL}`, { inventoryId: trail });
		await call("POST", "/presets/undo", { undoId });
		expect(await saved()).toEqual({
			[`0:${DYE}`]: blue,
			[`${medic}:${DYE}`]: red,
			[`${scout}:${TRAIL}`]: trail,
		});
		expect(await perClass(0)).toBe(true);
	});

	test("on all classes takes the place of each class's own pick", async () => {
		const { call } = await setup();
		const [red, blue] = [await own("Red"), await own("Blue")];
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/0/${DYE}`, { inventoryId: blue });
		await call("PUT", `/${scout}/${DYE}`, { inventoryId: blue });
		await call("PUT", `/${medic}/${DYE}`, { inventoryId: red });
		const before = await saved();
		const { undoId } = await call("POST", "/presets/slot", {
			classes: ALL,
			from: medic,
			presets: [0],
			slot: DYE,
		});
		expect(await saved()).toEqual({ [`0:${DYE}`]: red });
		await call("POST", "/presets/undo", { undoId });
		expect(await saved()).toEqual(before);
	});

	test("a class that has everyone's item again keeps no pick of its own", async () => {
		const { call } = await setup();
		const [red, blue] = [await own("Red"), await own("Blue")];
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		await call("PUT", `/${scout}/${DYE}`, { inventoryId: blue });
		await call("POST", "/presets/slot", {
			classes: [SCOUT],
			from: 0,
			presets: [0],
			slot: DYE,
		});
		expect(await saved()).toEqual({ [`0:${DYE}`]: red });
	});

	test("never makes a preset with one set differ per class", async () => {
		const { call } = await setup();
		const red = await own("Red");
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		const body = { from: 0, presets: [0, 1], slot: DYE };
		await call("POST", "/presets/slot", { ...body, classes: [SCOUT] }, 409);
		await call("POST", "/presets/slot", { ...body, classes: ALL });
		expect(await saved()).toEqual({ [`0:${DYE}`]: red, [`1:${DYE}`]: red });
		expect(await perClass(1)).toBe(false);
	});

	test("a random item shows the same one on the other classes", async () => {
		const { call } = await setup();
		await own("Red", "Chat Dye", true);
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/${medic}/${DYE}`, { random: true });
		await call("POST", "/presets/slot", {
			classes: [SCOUT],
			from: medic,
			presets: [0],
			slot: DYE,
		});
		expect(await saved()).toEqual({
			[`${medic}:${DYE}`]: "random",
			[`${scout}:${DYE}`]: "random",
		});
		const rolls = await GameLoadoutRollModel.find({}).lean();
		expect(rolls.map(({ slot }) => slot).sort()).toEqual([
			`${scout}:chatdye`,
			`${medic}:chatdye`,
		]);
	});

	test("a name tag leaves the other name tag slot of that class", async () => {
		const { call } = await setup();
		const tag = await own("[VIP]", "Name Tag");
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/${medic}/${TAG}`, { inventoryId: tag });
		await call("PUT", `/${scout}/${TAG_AFTER}`, { inventoryId: tag });
		const before = await saved();
		const { undoId } = await call("POST", "/presets/slot", {
			classes: [SCOUT],
			from: medic,
			presets: [0],
			slot: TAG,
		});
		expect(await saved()).toEqual({
			[`${medic}:${TAG}`]: tag,
			[`${scout}:${TAG}`]: tag,
		});
		await call("POST", "/presets/undo", { undoId });
		expect(await saved()).toEqual(before);
	});
});

describe("take it off", () => {
	test("empties the slot of every class that has the item, in the chosen presets", async () => {
		const { call } = await setup();
		const [red, blue] = [await own("Red"), await own("Blue")];
		await call("PATCH", "/presets/0", { perClass: true });
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		await call("PUT", `/${scout}/${DYE}`, { inventoryId: blue });
		await call("PUT", `/${medic}/${DYE}`, { inventoryId: red });
		await call("PUT", `/1/${DYE}`, { inventoryId: red });
		await call("PUT", `/2/${DYE}`, { inventoryId: red });
		const before = await saved();
		const body = { classes: [], from: 0, presets: [0, 1], slot: DYE };
		const { undoId } = await call("POST", "/presets/slot", body);
		expect(await saved()).toEqual({
			[`2:${DYE}`]: red,
			[`${scout}:${DYE}`]: blue,
		});
		// Nothing is in the slot any more.
		await call("POST", "/presets/slot", body, 409);
		await call("POST", "/presets/undo", { undoId });
		expect(await saved()).toEqual(before);
	});

	test("refuses a preset or a slot that is not there", async () => {
		const { call } = await setup();
		const red = await own("Red");
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		const body = { classes: ALL, from: 0, presets: [0], slot: DYE };
		await call("POST", "/presets/slot", { ...body, presets: [8] }, 404);
		await call("POST", "/presets/slot", { ...body, slot: 999 }, 400);
		await call("POST", "/presets/slot", { ...body, classes: [10] }, 400);
	});
});
