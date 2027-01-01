// The loadout events: equip, random slots, unequip and presets.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	ProfileModel,
	Tf2ActiveLoadoutModel,
} from "@hype/db";
import { LOADOUT_SLOTS, LoadoutSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	give,
	joined,
	profileOf,
	resultsOf,
	run,
	type Snap,
	sectionOf,
	storeItem,
} from "./items.fixtures";

const A = "76561198000004321";

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"GameLoadoutRoll",
		"LoadoutSlot",
		"Tf2ActiveLoadout",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const flatOf = (snap: Snap, name: string) =>
	(snap.body?.flat as Record<string, Record<string, string>> | undefined)?.[
		name
	];

/* ---------------------------------- loadout -------------------------------- */

describe("loadout events", () => {
	test("equip uses the item's own slot, an explicit slot, and rejects a wrong slot", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const trail = await storeItem({
			function: "materials/trail.vmt",
			loadoutSlot: 16,
			name: "Fire Trail",
			type: "Trail",
		});
		const emote = await storeItem({
			function: "smile",
			name: "Smile",
			type: "Emote",
		});
		const t = await give(A, trail._id);
		const e = await give(A, emote._id);

		expect(await run(sim, "items.equip", A, { inventoryId: t })).toMatchObject({
			result: {
				function: "materials/trail.vmt",
				preset: 0,
				random: false,
				slot: "trail",
			},
			status: "applied",
		});
		expect(
			await run(sim, "items.equip", A, { inventoryId: e, slot: "spray3" })
		).toMatchObject({ result: { slot: "spray3" }, status: "applied" });
		expect(await run(sim, "items.equip", A, { inventoryId: e })).toMatchObject({
			result: { slot: "emote1" },
		});
		expect(
			await run(sim, "items.equip", A, { inventoryId: t, slot: "emote2" })
		).toMatchObject({ code: "WRONG_SLOT", status: "rejected" });
		expect(
			await run(sim, "items.equip", A, { inventoryId: e, slot: "nope" })
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });

		const snap = await sim.snapshot(A, { sections: ["loadout"] });
		const loadout = LoadoutSectionSchema.parse(sectionOf(snap, "loadout"));
		expect(Object.keys(loadout.slots)).toEqual(["trail", "emote1", "spray3"]);
		expect(flatOf(snap, "loadout")?.["loadout.slots.trail.function"]).toBe(
			"materials/trail.vmt"
		);
	});

	test("random slots are rolled from favourites, persisted, deterministic and re-rolled only by events", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const items = await Promise.all(
			["One", "Two", "Three", "Four"].map((name) =>
				storeItem({ function: name.toLowerCase(), name, type: "Emote" })
			)
		);
		for (const item of items) {
			// biome-ignore lint/performance/noAwaitInLoops: fixture order matters
			await give(A, item._id, { favourite: true });
		}
		await give(A, (await storeItem({ name: "Other", type: "Trail" }))._id, {
			favourite: true,
		});

		const equip = await run(sim, "items.equip", A, {
			random: true,
			slot: "emote4",
		});
		expect(equip?.status).toBe("applied");
		const rolled =
			(equip?.result as { itemRef: string } | undefined)?.itemRef ?? "";
		expect(items.map((i) => String(i.legacyId))).toContain(rolled);

		const first = await sim.snapshot(A, { sections: ["loadout"] });
		const again = await sim.snapshot(A, { sections: ["loadout"] });
		expect(first.etag).toBeTruthy();
		expect(again.etag).toBe(first.etag);
		const section = LoadoutSectionSchema.parse(sectionOf(first, "loadout"));
		expect(section.slots.emote4).toMatchObject({
			itemRef: rolled,
			random: true,
		});

		const reroll = sim.emit("items.loadout.reroll", A, {});
		const { responses } = await sim.flush({ duplicate: true });
		const [r1, r2] = resultsOf(sim, responses, reroll.seq);
		expect(r1?.status).toBe("applied");
		expect(r2?.status).toBe("duplicate");
		const roll = await GameLoadoutRollModel.findOne({
			slot: "0:emote4",
		}).lean();
		expect(roll?.eventId).toBe(sim.eventId(reroll.seq));
		expect(
			(r1?.result as { rolled: Record<string, string> } | undefined)?.rolled
				.emote4
		).toBe(roll?.itemRef);

		// The rolled row is unfavourited: the section shows an unresolved random slot
		// (no stale item) until the next roll.
		await InventoryItemModel.updateMany({}, { $set: { favourite: false } });
		const stale = await sim.snapshot(A, { sections: ["loadout"] });
		expect(
			LoadoutSectionSchema.parse(sectionOf(stale, "loadout")).slots.emote4
		).toMatchObject({ itemRef: "", random: true });
		expect(await run(sim, "items.loadout.reroll", A, {})).toMatchObject({
			result: { rolled: { emote4: "" } },
		});
	});

	test("unequip, unequip all and preset switch (last write wins)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Player", sim.now() - 120);
		await sim.flush();
		const dye = await storeItem({
			function: "FF0000",
			name: "Red",
			type: "Chat Dye",
		});
		const d = await give(A, dye._id);
		await run(sim, "items.equip", A, { inventoryId: d });
		await run(sim, "items.equip", A, { inventoryId: d, preset: 2 });
		expect(await LoadoutSlotModel.countDocuments({})).toBe(2);

		expect(
			await run(sim, "items.unequip", A, { slot: "chatdye" })
		).toMatchObject({
			result: { preset: 0, slot: "chatdye" },
			status: "applied",
		});
		expect(await LoadoutSlotModel.countDocuments({ preset: 0 })).toBe(0);
		expect(await run(sim, "items.unequipAll", A, { preset: 2 })).toMatchObject({
			result: { cleared: 1, preset: 2 },
		});

		const now = sim.now();
		expect(
			await run(sim, "items.preset.set", A, { preset: 3 }, { occurredAt: now })
		).toMatchObject({ result: { applied: true, preset: 3 } });
		// An older replayed switch does not override the newer one.
		expect(
			await run(
				sim,
				"items.preset.set",
				A,
				{ preset: 5 },
				{ occurredAt: now - 30 }
			)
		).toMatchObject({ result: { applied: false, preset: 5 } });
		const p = await profileOf(A);
		expect(p?.gameSettings?.loadoutPreset).toBe(3);
		const snap = await sim.snapshot(A, { sections: ["loadout", "settings"] });
		expect(
			(sectionOf(snap, "loadout") as { preset: number } | undefined)?.preset
		).toBe(3);
		// Events now default to the active preset.
		await run(sim, "items.equip", A, { inventoryId: d });
		expect(await LoadoutSlotModel.countDocuments({ preset: 3 })).toBe(1);
	});

	test("an older switch that arrives late leaves a choice on the website", async () => {
		const { setActivePreset } = await import("../../inventory/loadout");
		const sim = await createSimServer(app);
		sim.connect(A, "Player", sim.now() - 120);
		await sim.flush();
		const switchTo = async (preset: number, occurredAt: number) =>
			(await run(sim, "items.preset.set", A, { preset }, { occurredAt }))
				?.result;
		const inUse = async () => (await profileOf(A))?.gameSettings?.loadoutPreset;
		expect(await switchTo(2, sim.now() - 60)).toMatchObject({ applied: true });

		const userId = (await profileOf(A))?.userId;
		if (!userId) {
			throw new Error("The player has no profile");
		}
		await setActivePreset({ steamId: A, userId }, 3);
		expect(await switchTo(5, sim.now() - 30)).toMatchObject({ applied: false });
		expect(await inUse()).toBe(3);

		// A switch after it counts, also within the same second.
		expect(await switchTo(5, sim.now())).toMatchObject({ applied: true });
		expect(await inUse()).toBe(5);
	});

	test("an older change of a slot that arrives late leaves a newer choice", async () => {
		const { equipFromWebsite } = await import("./web-picks");
		const sim = await createSimServer(app);
		sim.connect(A, "Player", sim.now() - 120);
		await sim.flush();
		const dye = async (name: string) =>
			await give(A, (await storeItem({ name, type: "Chat Dye" }))._id);
		const [red, blue] = [await dye("Red"), await dye("Blue")];
		const worn = async () =>
			LoadoutSectionSchema.parse(
				sectionOf(await sim.snapshot(A, { sections: ["loadout"] }), "loadout")
			).slots.chatdye?.name;
		const userId = (await profileOf(A))?.userId;
		if (!userId) {
			throw new Error("The player has no profile");
		}
		const slot = LOADOUT_SLOTS.chatdye?.id ?? 0;
		await equipFromWebsite({ steamId: A, userId }, blue, 0, slot);

		const late = { occurredAt: sim.now() - 30 };
		expect(
			await run(sim, "items.equip", A, { inventoryId: red }, late)
		).toMatchObject({ code: "NEWER_CHOICE", status: "rejected" });
		expect(
			await run(sim, "items.unequip", A, { slot: "chatdye" }, late)
		).toMatchObject({ code: "NEWER_CHOICE", status: "rejected" });
		expect(await run(sim, "items.unequipAll", A, {}, late)).toMatchObject({
			result: { cleared: 0 },
		});
		expect(await worn()).toBe("Blue");

		// A change after it counts, also within the same second.
		expect(
			await run(sim, "items.equip", A, { inventoryId: red })
		).toMatchObject({ status: "applied" });
		expect(await worn()).toBe("Red");
	});

	test("unequip all keeps the TF2 loadouts (#4284)", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const creationId = new mongoose.Types.ObjectId();
		await Tf2ActiveLoadoutModel.create({
			class: "heavy",
			creationId,
			preset: 0,
			userId: (await profileOf(A))?.userId,
		});
		const dye = await storeItem({ name: "Red", type: "Chat Dye" });
		await run(sim, "items.equip", A, { inventoryId: await give(A, dye._id) });
		expect(await run(sim, "items.unequipAll", A, {})).toMatchObject({
			result: { cleared: 1, preset: 0 },
		});
		expect(await Tf2ActiveLoadoutModel.countDocuments({ creationId })).toBe(1);
	});

	test("a preset tied to a server is used there, and only there (#169)", async () => {
		const here = await createSimServer(app);
		here.connect(A, "Player", here.now() - 120);
		await here.flush();
		const [red, blue] = await Promise.all(
			["Red", "Blue"].map(async (name) => {
				const dye = await storeItem({ name, type: "Chat Dye" });
				return await give(A, dye._id);
			})
		);
		await run(here, "items.equip", A, { inventoryId: red });
		await run(here, "items.equip", A, { inventoryId: blue, preset: 2 });
		const at = new Date((here.now() - 60) * 1000);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { [`serverPresets.${here.serverId}`]: { at, preset: 2 } } }
		);
		const loadoutOn = async (sim: typeof here) =>
			LoadoutSectionSchema.parse(
				sectionOf(await sim.snapshot(A, { sections: ["loadout"] }), "loadout")
			);
		const tied = await loadoutOn(here);
		expect(tied.preset).toBe(2);
		expect(tied.slots.chatdye?.name).toBe("Blue");

		// Without a preset an event is about the one in use on its server.
		expect(
			await run(here, "items.unequip", A, { slot: "chatdye" })
		).toMatchObject({ result: { preset: 2, slot: "chatdye" } });

		// Switching here changes this server's preset, not the current one.
		expect(await run(here, "items.preset.set", A, { preset: 4 })).toMatchObject(
			{ result: { applied: true, preset: 4 } }
		);
		expect(
			await run(
				here,
				"items.preset.set",
				A,
				{ preset: 5 },
				{ occurredAt: here.now() - 30 }
			)
		).toMatchObject({ result: { applied: false, preset: 5 } });
		expect((await loadoutOn(here)).preset).toBe(4);
		expect((await profileOf(A))?.gameSettings?.loadoutPreset ?? 0).toBe(0);

		const other = await createSimServer(app);
		await joined(other, A);
		const fallback = await loadoutOn(other);
		expect(fallback.preset).toBe(0);
		expect(fallback.slots.chatdye?.name).toBe("Red");
	});
});
