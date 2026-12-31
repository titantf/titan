// What the website changes in a slot is what the game shows (#5846), and a
// class copied to everyone never leaves one thing in two slots (#5847).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { loadoutLayer, type PresetUndo } from "@hype/contracts/loadout-presets";
import { PET_HAT_SLOT_IDS } from "@hype/contracts/mini-hat-type";
import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import { LoadoutSlotModel, mongoose } from "@hype/db";
import { LOADOUT_SLOTS, LoadoutSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	give,
	joined,
	profileOf,
	run,
	sectionOf,
	storeItem,
} from "./items.fixtures";

const A = "76561198000004321";
const MEDIC = 7;
const MEDIC_LAYER = loadoutLayer(0, MEDIC);
const DYE = LOADOUT_SLOTS.chatdye?.id ?? 0;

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
	return async <T>(method: string, path: string, body?: unknown) => {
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
		expect({ json, status: res.status }).toMatchObject({ status: 200 });
		return json as T;
	};
}

async function setup() {
	const sim = await createSimServer(app);
	await joined(sim, A);
	return { call: await website(), sim };
}

const dye = async (name: string) =>
	await give(A, (await storeItem({ name, type: "Chat Dye" }))._id);

const nameTag = async (favourite = false) => {
	const item = await storeItem({ name: "Name Tag: Pro", type: "Name Tag" });
	return await give(A, item._id, { favourite });
};

const inGame = async (sim: SimServer) =>
	LoadoutSectionSchema.parse(
		sectionOf(await sim.snapshot(A, { sections: ["loadout"] }), "loadout")
	);

const slotsOf = async (preset: number) =>
	(await LoadoutSlotModel.find({ preset }).sort({ slot: 1 }).lean()).map(
		({ slot }) => slot
	);

describe("a preset that shuffles by itself (#5846)", () => {
	/** Two dyes, and a spawn after which the game shows a shuffled one. */
	async function shuffling() {
		const { call, sim } = await setup();
		const [red, blue] = [await dye("Red"), await dye("Blue")];
		await call("PATCH", "/presets/0", {
			perClass: true,
			shuffle: { from: "owned", when: "spawn" },
		});
		const spawn = async () => {
			await run(sim, "items.loadout.moment", A, { when: "spawn" });
			expect((await inGame(sim)).slots.chatdye?.random).toBe(true);
		};
		await spawn();
		return { blue, call, red, sim, spawn };
	}

	test("shows an item put on or taken off on the website until the next shuffle", async () => {
		const { blue, call, red, sim, spawn } = await shuffling();
		for (const [inventoryId, name] of [
			[red, "Red"],
			[blue, "Blue"],
		]) {
			// biome-ignore-start lint/performance/noAwaitInLoops: one change after the other
			await call("PUT", `/0/${DYE}`, { inventoryId });
			expect((await inGame(sim)).slots.chatdye).toMatchObject({
				name,
				random: false,
			});
			await spawn();
			// biome-ignore-end lint/performance/noAwaitInLoops: one change after the other
		}
		await call("DELETE", `/0/${DYE}`);
		expect((await inGame(sim)).slots.chatdye).toBeUndefined();
	});

	test("shows a class what the website changed for that class", async () => {
		const { blue, call, red, sim, spawn } = await shuffling();
		await call("PUT", `/0/${DYE}`, { inventoryId: red });
		await spawn();
		await call("PUT", `/${MEDIC_LAYER}/${DYE}`, { inventoryId: blue });
		const { classes, slots } = await inGame(sim);
		expect(classes?.[String(MEDIC)]?.chatdye?.name).toBe("Blue");
		expect(slots.chatdye).toMatchObject({ name: "Red", random: false });

		await spawn();
		await call("DELETE", `/${MEDIC_LAYER}/${DYE}`);
		const after = await inGame(sim);
		expect(after.classes).toBeUndefined();
		expect(after.slots.chatdye?.name).toBe("Red");
	});

	test("shows a class that was copied to everyone", async () => {
		const { blue, call, sim, spawn } = await shuffling();
		await call("PUT", `/${MEDIC_LAYER}/${DYE}`, { inventoryId: blue });
		await spawn();
		await call("POST", "/presets/copy", { from: MEDIC_LAYER, to: [0] });
		expect((await inGame(sim)).slots.chatdye).toMatchObject({
			name: "Blue",
			random: false,
		});
	});
});

test("a name tag put on one side leaves the Random Item on the other side (#5846)", async () => {
	const { call, sim } = await setup();
	const inventoryId = await nameTag(true);
	await call("PUT", `/0/${NAME_TAG_SLOT.front}`, { random: true });
	expect((await inGame(sim)).slots.nametag?.name).toBe("Name Tag: Pro");
	await call("PUT", `/0/${NAME_TAG_SLOT.back}`, { inventoryId });
	const { slots } = await inGame(sim);
	expect(slots.nametagpost?.name).toBe("Name Tag: Pro");
	expect(slots.nametag).toMatchObject({ itemRef: "", random: true });
});

test("a name tag put on in a preset that shuffles by itself is not rolled on the other side", async () => {
	const { call, sim } = await setup();
	const inventoryId = await nameTag();
	await call("PATCH", "/presets/0", {
		shuffle: { from: "owned", when: "spawn" },
	});
	await run(sim, "items.loadout.moment", A, { when: "spawn" });
	expect((await inGame(sim)).slots.nametag?.name).toBe("Name Tag: Pro");
	await call("PUT", `/0/${NAME_TAG_SLOT.back}`, { inventoryId });
	const { slots } = await inGame(sim);
	expect(slots.nametagpost?.name).toBe("Name Tag: Pro");
	expect(slots.nametag).toBeUndefined();
});

describe("a class copied to everyone (#5847)", () => {
	const { back, front } = NAME_TAG_SLOT;

	test("never leaves its name tag in a Random Item on the other side", async () => {
		const { call, sim } = await setup();
		const inventoryId = await nameTag(true);
		await call("PUT", `/0/${back}`, { random: true });
		await call("PUT", `/${MEDIC_LAYER}/${front}`, { inventoryId });
		expect((await inGame(sim)).slots.nametagpost?.name).toBe("Name Tag: Pro");
		await call("POST", "/presets/copy", { from: MEDIC_LAYER, to: [0] });
		const { slots } = await inGame(sim);
		expect(slots.nametag?.name).toBe("Name Tag: Pro");
		expect(slots.nametagpost).toMatchObject({ itemRef: "", random: true });
	});

	test("never brings a Random Item with the name tag of the other side", async () => {
		const { call, sim } = await setup();
		const inventoryId = await nameTag(true);
		await call("PUT", `/0/${back}`, { inventoryId });
		await call("PUT", `/${MEDIC_LAYER}/${front}`, { random: true });
		await call("POST", "/presets/copy", { from: MEDIC_LAYER, to: [0] });
		const { slots } = await inGame(sim);
		expect(slots.nametagpost?.name).toBe("Name Tag: Pro");
		expect(slots.nametag).toMatchObject({ itemRef: "", random: true });
	});

	test("takes its name tag out of the other side, and Undo puts it back", async () => {
		const { call } = await setup();
		const inventoryId = await nameTag();
		await call("PUT", `/0/${back}`, { inventoryId });
		await call("PUT", `/0/${DYE}`, { inventoryId: await dye("Red") });
		await call("PUT", `/${MEDIC_LAYER}/${front}`, { inventoryId });
		const before = await slotsOf(0);
		const { undoId } = await call<PresetUndo>("POST", "/presets/copy", {
			from: MEDIC_LAYER,
			to: [0],
		});
		// The dye of everyone stays: the class has none.
		expect((await slotsOf(0)).sort()).toEqual([front, DYE].sort());
		await call("POST", "/presets/undo", { undoId });
		expect(await slotsOf(0)).toEqual(before);
	});

	test("takes its mini hat out of the other hat slot, and leaves another copy", async () => {
		const { call } = await setup();
		const [low, middle, high] = PET_HAT_SLOT_IDS;
		const { _id: itemId } = await storeItem({
			name: "Mini Hat: Dueler",
			type: "Mini Hat",
		});
		const [one, two] = [await give(A, itemId), await give(A, itemId)];
		const profile = await profileOf(A);
		const worn = (preset: number, slot: number, inventoryId: string) => ({
			inventoryId: new mongoose.Types.ObjectId(inventoryId),
			itemId,
			preset,
			slot,
			steamId: A,
			userId: profile?.userId,
		});
		await LoadoutSlotModel.create([
			worn(0, low, one),
			worn(0, middle, two),
			worn(MEDIC_LAYER, high, one),
		]);
		await call("POST", "/presets/copy", { from: MEDIC_LAYER, to: [0] });
		expect(await slotsOf(0)).toEqual([middle, high]);
		// And everyone's hats go along to a class.
		await call("POST", "/presets/copy", { from: 0, to: [MEDIC_LAYER] });
		expect(await slotsOf(MEDIC_LAYER)).toEqual([middle, high]);
	});
});
