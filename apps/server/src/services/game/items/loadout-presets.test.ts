// Loadout presets end to end (#2024): the website adds, names, copies, shuffles
// and deletes them, and the game gets the preset in use with its class picks.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	type LoadoutPresetsResponse,
	type LoadoutPresetView,
	loadoutLayer,
	type PresetUndo,
} from "@hype/contracts/loadout-presets";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutPresetsModel,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import {
	LOADOUT_SLOTS,
	LoadoutPresetListSchema,
	LoadoutSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { give, profileOf, run, sectionOf, storeItem } from "./items.fixtures";

const A = "76561198000004321";
const MEDIC = 7;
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
	return async <T>(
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

async function setup(joinedAgo = 0) {
	const sim = await createSimServer(app);
	sim.connect(A, "Player", sim.now() - joinedAgo);
	await sim.flush();
	return { call: await website(), sim };
}

const dye = async (name: string, favourite = false) =>
	await give(A, (await storeItem({ name, type: "Chat Dye" }))._id, {
		favourite,
	});

const inGame = async (sim: SimServer) =>
	LoadoutSectionSchema.parse(
		sectionOf(await sim.snapshot(A, { sections: ["loadout"] }), "loadout")
	);

const rowsIn = (preset: number) => LoadoutSlotModel.countDocuments({ preset });

describe("the list", () => {
	test("is A to H for a player who never changed it, and nothing is stored", async () => {
		const { call } = await setup();
		const red = await dye("Red");
		await call("PUT", `/1/${DYE}`, { inventoryId: red });
		const list = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(list.presets.map(({ name }) => name).join("")).toBe("ABCDEFGH");
		expect(Object.keys(list.layers)).toEqual(["1"]);
		expect(list.layers["1"]?.[0]).toMatchObject({
			item: { name: "Red" },
			slot: DYE,
		});
		expect(await LoadoutPresetsModel.countDocuments({})).toBe(0);
	});

	test("a ninth preset with a name reaches the game", async () => {
		const { call, sim } = await setup();
		const added = await call<LoadoutPresetView>("POST", "/presets", {
			name: "Boss  fight",
		});
		expect(added).toMatchObject({ id: 8, name: "Boss fight", named: true });
		const red = await dye("Red");
		await call("PUT", `/8/${DYE}`, { inventoryId: red });
		await call("PATCH", "/presets/0", { name: "Daily" });
		expect(
			await run(sim, "items.preset.set", A, { name: "boss" })
		).toMatchObject({
			result: { applied: true, name: "Boss fight", preset: 8 },
		});
		const section = await inGame(sim);
		expect(section).toMatchObject({ name: "Boss fight", preset: 8 });
		expect(section.slots.chatdye?.name).toBe("Red");
		// The app and older pages see the ninth preset while it is in use.
		const old = await call<{ presets: { preset: number }[] }>("GET", "");
		expect(old.presets.map(({ preset }) => preset)).toContain(8);

		const res = await sim.request("GET", `/players/${A}/loadout/presets`);
		const menu = LoadoutPresetListSchema.parse(await res.json());
		expect(menu.active).toBe(8);
		expect(menu.presets[0]).toEqual({ id: 0, name: "Daily" });
		expect(menu.presets.at(-1)).toEqual({ id: 8, name: "Boss fight" });
	});

	test("refuses a name that is taken or empty, and a preset that is not there", async () => {
		const { call } = await setup();
		await call("PATCH", "/presets/0", { name: "Medic" });
		await call("PATCH", "/presets/1", { name: "medic" }, 409);
		await call("PATCH", "/presets/1", { name: "C" }, 409);
		await call("PATCH", "/presets/1", { name: "  " }, 400);
		await call("PATCH", "/presets/8", { name: "New" }, 404);
		await call("PATCH", "/active", { preset: 8 }, 404);
		const red = await dye("Red");
		await call("PUT", `/8/${DYE}`, { inventoryId: red }, 404);
		// The letter is free again once the name is gone.
		expect(
			await call<LoadoutPresetView>("PATCH", "/presets/0", { name: null })
		).toMatchObject({ name: "A", named: false });
	});

	test("keeps the order, and a preset the page did not know goes last", async () => {
		const { call } = await setup();
		await call("PUT", "/presets/order", { ids: [2, 0, 1] });
		const { presets } = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(presets.map(({ id }) => id)).toEqual([2, 0, 1, 3, 4, 5, 6, 7]);
	});
});

describe("a pick per class", () => {
	test("reaches the game next to everyone's", async () => {
		const { call, sim } = await setup();
		const [red, blue] = [await dye("Red"), await dye("Blue")];
		const medic = loadoutLayer(0, MEDIC);
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		await call("PUT", `/${medic}/${DYE}`, { inventoryId: blue });
		// Not before the preset is set to differ per class.
		expect((await inGame(sim)).classes).toBeUndefined();
		await call("PATCH", "/presets/0", { perClass: true });
		const section = await inGame(sim);
		expect(section.slots.chatdye?.name).toBe("Red");
		expect(section.classes?.["7"]?.chatdye?.name).toBe("Blue");
		expect(Object.keys(section.classes ?? {})).toEqual(["7"]);

		// In game, Medic changes the pick of Medic; Scout that of everyone.
		const green = await dye("Green");
		await run(sim, "items.equip", A, { class: MEDIC, inventoryId: green });
		const after = await inGame(sim);
		expect(after.slots.chatdye?.name).toBe("Red");
		expect(after.classes?.["7"]?.chatdye?.name).toBe("Green");
		await run(sim, "items.equip", A, { class: 1, inventoryId: blue });
		expect((await inGame(sim)).slots.chatdye?.name).toBe("Blue");
	});

	test("is copied to other classes, and back with Undo", async () => {
		const { call } = await setup();
		const [red, blue] = [await dye("Red"), await dye("Blue")];
		const layers = [1, 2, 3].map((one) => loadoutLayer(0, one));
		await call("PUT", `/${layers[0]}/${DYE}`, { inventoryId: red });
		await call("PUT", `/${layers[1]}/${DYE}`, { inventoryId: blue });
		const { undoId } = await call<PresetUndo>("POST", "/presets/copy", {
			from: layers[0],
			to: layers.slice(1),
		});
		const names = async () => {
			const list = await call<LoadoutPresetsResponse>("GET", "/presets");
			return layers.map((one) => list.layers[String(one)]?.[0]?.item?.name);
		};
		expect(await names()).toEqual(["Red", "Red", "Red"]);
		await call("POST", "/presets/undo", { undoId });
		expect(await names()).toEqual(["Red", "Blue", undefined]);
		await call("POST", "/presets/undo", { undoId }, 404);
	});

	test("Undo of a copy to a class switches the picks per class off again (#4450)", async () => {
		const { call, sim } = await setup();
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		// A pick of Medic from a time the switch was on.
		await call("PUT", `/${loadoutLayer(0, MEDIC)}/${DYE}`, {
			inventoryId: await dye("Blue"),
		});
		const { undoId } = await call<PresetUndo>("POST", "/presets/copy", {
			from: 0,
			to: [loadoutLayer(0, 1)],
		});
		expect((await inGame(sim)).classes?.["7"]?.chatdye?.name).toBe("Blue");
		await call("POST", "/presets/undo", { undoId });
		const { presets } = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(presets[0]?.perClass).toBe(false);
		expect((await inGame(sim)).classes).toBeUndefined();
	});
});

describe("duplicate, clear and delete", () => {
	test("a duplicate stands next to its preset with the same picks", async () => {
		const { call } = await setup();
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		await call("PUT", `/${loadoutLayer(0, MEDIC)}/${DYE}`, {
			inventoryId: await dye("Blue"),
		});
		const copy = await call<LoadoutPresetView>("POST", "/presets/0/duplicate");
		expect(copy).toMatchObject({ id: 8, name: "A 2" });
		expect(await rowsIn(8)).toBe(1);
		expect(await rowsIn(loadoutLayer(8, MEDIC))).toBe(1);
		const { presets } = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(presets.slice(0, 3).map(({ id }) => id)).toEqual([0, 8, 1]);
	});

	test("the name of a duplicate fits the game's menu too (#6468)", async () => {
		const { call } = await setup();
		await call("PATCH", "/presets/0", { name: "亀".repeat(21) });
		const copy = await call<LoadoutPresetView>("POST", "/presets/0/duplicate");
		expect(copy.name).toBe(`${"亀".repeat(20)} 2`);
	});

	test("Clear and Undo", async () => {
		const { call } = await setup();
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		const { cleared, undoId } = await call<PresetUndo & { cleared: number }>(
			"DELETE",
			"/0"
		);
		expect(cleared).toBe(1);
		expect(await rowsIn(0)).toBe(0);
		await call("POST", "/presets/undo", { undoId });
		expect(await rowsIn(0)).toBe(1);
	});

	test("Delete takes the preset before it, and Undo brings all of it back", async () => {
		const { call, sim } = await setup();
		await call("PUT", `/2/${DYE}`, { inventoryId: await dye("Red") });
		await call("PATCH", "/presets/2", { classes: [MEDIC], name: "Healer" });
		await call("PATCH", "/active", { preset: 2 });
		await call("PUT", `/servers/${sim.serverId}`, { preset: 2 });
		const gone = await call<PresetUndo & { activePreset: number }>(
			"DELETE",
			"/presets/2"
		);
		expect(gone.activePreset).toBe(1);
		expect(await rowsIn(2)).toBe(0);
		expect((await inGame(sim)).preset).toBe(1);

		await call("POST", "/presets/undo", { undoId: gone.undoId });
		const list = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(list.activePreset).toBe(2);
		expect(list.presets[2]).toMatchObject({
			classes: [MEDIC],
			id: 2,
			name: "Healer",
		});
		expect(list.serverPresets).toEqual({ [sim.serverId]: 2 });
		expect((await inGame(sim)).slots.chatdye?.name).toBe("Red");
	});

	test("the last preset stays", async () => {
		const { call } = await setup();
		for (const id of [1, 2, 3, 4, 5, 6, 7]) {
			// biome-ignore lint/performance/noAwaitInLoops: one change after the other
			await call("DELETE", `/presets/${id}`);
		}
		await call("DELETE", "/presets/0", undefined, 409);
		// The number of a deleted preset is not used again.
		expect(await call<LoadoutPresetView>("POST", "/presets", {})).toMatchObject(
			{ id: 8 }
		);
	});
});

describe("shuffle", () => {
	test("changes only the slots it is given, and no item", async () => {
		const { call } = await setup();
		await dye("Red", true);
		await dye("Blue");
		const trail = await storeItem({ name: "Fire", type: "Trail" });
		await give(A, trail._id);
		const before = await InventoryItemModel.find().sort({ _id: 1 }).lean();
		const { undoId } = await call<PresetUndo>("POST", "/presets/0/shuffle", {
			from: "favourites",
			slots: [DYE],
		});
		const { layers } = await call<LoadoutPresetsResponse>("GET", "/presets");
		expect(layers["0"]?.map(({ item, slot }) => [slot, item?.name])).toEqual([
			[DYE, "Red"],
		]);
		await call("POST", "/presets/0/shuffle", { from: "owned", slots: [TRAIL] });
		expect(await rowsIn(0)).toBe(2);
		expect(await InventoryItemModel.find().sort({ _id: 1 }).lean()).toEqual(
			before
		);
		await call("POST", "/presets/undo", { undoId });
		expect(await rowsIn(0)).toBe(0);
	});

	test("leaves a locked slot alone and says when nothing fits", async () => {
		const { call } = await setup();
		await dye("Red", true);
		await call("PATCH", "/presets/0", { locks: [DYE] });
		await call(
			"POST",
			"/presets/0/shuffle",
			{ from: "favourites", slots: [DYE] },
			409
		);
		expect(await rowsIn(0)).toBe(0);
	});

	test("never puts your only name tag in both name tag slots (#5794)", async () => {
		const { call } = await setup();
		const tag = await storeItem({ name: "Name Tag: Pro", type: "Name Tag" });
		const inventoryId = await give(A, tag._id);
		await dye("Red");
		const worn = async () => {
			await call("POST", "/presets/0/shuffle", { from: "owned" });
			const { layers } = await call<LoadoutPresetsResponse>("GET", "/presets");
			return layers["0"]
				?.map(({ slot }) => slot)
				.filter((slot) => slot === TAG || slot === TAG_AFTER);
		};
		await call("PUT", `/0/${TAG_AFTER}`, { inventoryId });
		expect(await worn()).toEqual([TAG_AFTER]);
		// In front of the name it stays there.
		await call("PUT", `/0/${TAG}`, { inventoryId });
		expect(await worn()).toEqual([TAG]);
	});

	test("on every spawn it rolls again and the picks stay saved", async () => {
		const { call, sim } = await setup();
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		await call("PATCH", "/presets/0", {
			shuffle: { from: "owned", when: "spawn" },
		});
		expect((await inGame(sim)).moments).toEqual({
			class: false,
			when: "spawn",
		});
		await dye("Blue");
		const seen = new Set<string | undefined>();
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore-start lint/performance/noAwaitInLoops: one spawn after the other
			await run(sim, "items.loadout.moment", A, { when: "spawn" });
			seen.add((await inGame(sim)).slots.chatdye?.name);
			// biome-ignore-end lint/performance/noAwaitInLoops: one spawn after the other
		}
		expect([...seen].every((name) => name === "Red" || name === "Blue")).toBe(
			true
		);
		expect(await GameLoadoutRollModel.countDocuments({})).toBeGreaterThan(0);
		await call("PATCH", "/presets/0", { shuffle: null });
		const section = await inGame(sim);
		expect(section.slots.chatdye).toMatchObject({ name: "Red", random: false });
		expect(section.moments).toBeUndefined();
	});
});

describe("random slots and shuffles in game", () => {
	test("a preset the website puts in use has its random slots filled (#4286)", async () => {
		const { call, sim } = await setup();
		for (const preset of [1, 2, 3]) {
			// biome-ignore lint/performance/noAwaitInLoops: one change after the other
			await call("PUT", `/${preset}/${DYE}`, { random: true });
		}
		// Those had nothing to roll; from now on there is a favourite.
		await dye("Red", true);
		const shown = async () => {
			const { preset, slots } = await inGame(sim);
			return [preset, slots.chatdye?.name];
		};
		await call("PATCH", "/active", { preset: 2 });
		expect(await shown()).toEqual([2, "Red"]);
		await call("DELETE", "/presets/2");
		expect(await shown()).toEqual([1, "Red"]);
		await call("PUT", `/servers/${sim.serverId}`, { preset: 3 });
		expect(await shown()).toEqual([3, "Red"]);
	});

	test("a class sees what it changed in a shuffled slot (#4287)", async () => {
		const { call, sim } = await setup();
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		await call("PUT", `/${loadoutLayer(0, MEDIC)}/${DYE}`, {
			inventoryId: await dye("Blue"),
		});
		await call("PATCH", "/presets/0", {
			perClass: true,
			shuffle: { from: "owned", when: "spawn" },
		});
		const green = await dye("Green");
		const spawn = async () => {
			await run(sim, "items.loadout.moment", A, { when: "spawn" });
			const { classes, slots } = await inGame(sim);
			expect(classes).toBeUndefined();
			expect(slots.chatdye?.random).toBe(true);
		};
		await spawn();
		await run(sim, "items.equip", A, { class: MEDIC, inventoryId: green });
		expect((await inGame(sim)).classes?.["7"]?.chatdye?.name).toBe("Green");

		// The next spawn shuffles again; then Medic takes the slot off.
		await spawn();
		await run(sim, "items.unequip", A, { class: MEDIC, slot: "chatdye" });
		const { classes, slots } = await inGame(sim);
		expect(classes).toBeUndefined();
		expect(slots.chatdye).toMatchObject({ name: "Red", random: false });
	});
});

describe("moments", () => {
	test("a class takes its preset and the next one goes back", async () => {
		const { call, sim } = await setup();
		await call("PATCH", "/presets/3", { classes: [MEDIC] });
		const play = async (classType: number) =>
			(
				await run(sim, "items.loadout.moment", A, {
					class: classType,
					when: "class",
				})
			)?.result;
		expect(await play(1)).toMatchObject({ changed: false, preset: 0 });
		expect(await play(MEDIC)).toMatchObject({ changed: true, preset: 3 });
		expect((await inGame(sim)).preset).toBe(3);
		expect(await play(1)).toMatchObject({ changed: true, preset: 0 });

		// A preset of this server goes first.
		await call("PUT", `/servers/${sim.serverId}`, { preset: 5 });
		expect(await play(MEDIC)).toMatchObject({ changed: false, preset: 5 });
	});

	test("a moment from before a choice on the website changes nothing", async () => {
		const { call, sim } = await setup(120);
		await call("PATCH", "/presets/3", { classes: [MEDIC] });
		await call("PATCH", "/active", { preset: 2 });
		const late = await run(
			sim,
			"items.loadout.moment",
			A,
			{ class: MEDIC, when: "class" },
			{ occurredAt: sim.now() - 30 }
		);
		expect(late?.result).toMatchObject({ changed: false, preset: 2 });
	});

	test("a random preset is another one than now", async () => {
		const { call, sim } = await setup();
		await call("PUT", "/presets/random", { when: "round" });
		const spawn = await run(sim, "items.loadout.moment", A, { when: "spawn" });
		expect(spawn?.result).toMatchObject({ changed: false, preset: 0 });
		const round = await run(sim, "items.loadout.moment", A, { when: "round" });
		expect(round?.result).toMatchObject({ changed: true });
		expect((await inGame(sim)).preset).not.toBe(0);
	});
});

test("a settings patch cannot name a preset that was deleted", async () => {
	const { call, sim } = await setup();
	await call("DELETE", "/presets/4");
	await run(sim, "player.settings.set", A, { patch: { loadoutPreset: 4 } });
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	expect(profile?.gameSettings?.loadoutPreset ?? 0).toBe(0);
});
