// cosmetics.set: skins, effects, Titan+ and last-write-wins.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { GameCosmeticsModel, ProfileModel } from "@hype/db";
import {
	CosmeticsSectionSchema,
	type LwwResult,
	PET_LOOKS,
	RESPAWN_EFFECTS_FREE,
	RESPAWN_EFFECTS_PLUS,
	SKIN_MODELS_FREE,
	SKIN_MODELS_PLUS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { resetDodgeballCaches } from "./dodgeball";
import {
	A,
	givePlus,
	join,
	ok,
	rejected,
	run,
	section,
} from "./presentation-gamemodes.fixtures";

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	resetDodgeballCaches();
});

/* -------------------------------- cosmetics -------------------------------- */

describe("cosmetics.set", () => {
	test("free skin, body colour and respawn effect apply and show in the section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const [skin] = SKIN_MODELS_FREE;
		expect(
			ok<LwwResult>(
				await run(sim, "cosmetics.set", A, {
					class: "heavy",
					kind: "skin",
					value: skin,
				})
			)
		).toEqual({ applied: true, key: "skins.heavy" });
		ok(
			await run(sim, "cosmetics.set", A, {
				b: 3,
				g: 2,
				kind: "bodyColor",
				r: 1,
			})
		);
		ok(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_FREE[1],
			})
		);
		const body = CosmeticsSectionSchema.parse(
			await section(sim, A, "cosmetics")
		);
		expect(body.skins.heavy).toBe(skin);
		expect(body.skins.scout).toBe("");
		expect(body.bodyColor).toEqual({ b: 3, g: 2, r: 1 });
		expect(body.respawnEffect).toBe(RESPAWN_EFFECTS_FREE[1]);
	});

	test("Titan+ skins, effects and Random need Titan+; unknown values and classes are rejected", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: SKIN_MODELS_PLUS[0],
			}),
			"PLUS_REQUIRED"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: "Random",
			}),
			"PLUS_REQUIRED"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: "models/evil.mdl",
			}),
			"INVALID_VALUE"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "civilian",
				kind: "skin",
				value: "",
			}),
			"INVALID_PAYLOAD"
		);
		await givePlus(A);
		ok(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: SKIN_MODELS_PLUS[0],
			})
		);
		ok(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_PLUS[5],
			})
		);
		const body = CosmeticsSectionSchema.parse(
			await section(sim, A, "cosmetics")
		);
		expect(body.skins.spy).toBe(SKIN_MODELS_PLUS[0]);
		expect(body.respawnEffect).toBe(RESPAWN_EFFECTS_PLUS[5]);
	});

	test("Titan+ skins, effects and Random stop showing when Titan+ ends, and stay saved", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		const [free] = SKIN_MODELS_FREE;
		const [plus] = SKIN_MODELS_PLUS;
		const skins = { heavy: "Random", scout: free, spy: plus };
		const [, effect] = RESPAWN_EFFECTS_PLUS;
		const pick = async (payload: Record<string, unknown>) =>
			ok(await run(sim, "cosmetics.set", A, payload));
		await pick({ class: "heavy", kind: "skin", value: skins.heavy });
		await pick({ class: "scout", kind: "skin", value: skins.scout });
		await pick({ class: "spy", kind: "skin", value: skins.spy });
		await pick({ kind: "respawnEffect", value: effect });
		const shown = async () =>
			CosmeticsSectionSchema.parse(await section(sim, A, "cosmetics"));
		expect(await shown()).toMatchObject({ respawnEffect: effect, skins });

		await givePlus(A, -1);
		expect(await shown()).toMatchObject({
			respawnEffect: "",
			skins: { heavy: "", scout: free, spy: "" },
		});
		const doc = await GameCosmeticsModel.findOne({ steamId: A }).lean();
		expect(doc).toMatchObject({ respawnEffect: effect, skins });

		await givePlus(A);
		expect(await shown()).toMatchObject({ respawnEffect: effect, skins });
	});

	test("petLook: the look of the pet, a skin its owner may use", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const pick = (value: string) =>
			run(sim, "cosmetics.set", A, { kind: "petLook", value });
		const stored = async () =>
			(await GameCosmeticsModel.findOne({ steamId: A }).lean())?.petLook;
		const free = PET_LOOKS.find((look) => !look.plus)?.model ?? "";
		const plus = PET_LOOKS.find((look) => look.plus)?.model ?? "";

		expect(ok<LwwResult>(await pick(free))).toEqual({
			applied: true,
			key: "petLook",
		});
		expect(await stored()).toBe(free);
		rejected(await pick(plus), "PLUS_REQUIRED");
		rejected(await pick("Random"), "INVALID_VALUE");
		// A player skin without the size and moves of a pet.
		rejected(
			await pick("models/player/civilian/civilian.mdl"),
			"INVALID_VALUE"
		);
		expect(await stored()).toBe(free);

		await givePlus(A);
		ok(await pick(plus));
		expect(await stored()).toBe(plus);
		ok(await pick(""));
		expect(await stored()).toBe("");
	});

	test("last-write-wins: a newer website edit is not overwritten by a replayed game event", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await GameCosmeticsModel.create({
			respawnEffect: RESPAWN_EFFECTS_FREE[2],
			steamId: A,
			updatedAt: { respawnEffect: new Date(Date.now() + 60_000) },
			userId: profile?.userId,
		});
		const r = ok<LwwResult>(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_FREE[0],
			})
		);
		expect(r).toEqual({ applied: false, key: "respawnEffect" });
		const doc = await GameCosmeticsModel.findOne({ steamId: A }).lean();
		expect(doc?.respawnEffect).toBe(RESPAWN_EFFECTS_FREE[2]);
	});

	test("duplicate, lost-response and concurrent delivery apply once with the same result", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const row = sim.emit("cosmetics.set", A, {
			b: 10,
			g: 20,
			kind: "bodyColor",
			r: 30,
		});
		const lost = await sim.flush({ dropResponse: true });
		expect(lost.responses[0]?.status).toBe(200);
		const conc = await sim.flush({ concurrent: 3 });
		const statuses = conc.responses
			.flatMap((res) => res.body?.results ?? [])
			.filter((r) => r.id === sim.eventId(row.seq))
			.map((r) => r.status);
		expect(statuses).toEqual(["duplicate", "duplicate", "duplicate"]);
		const again = await sim.postBatch(sim.batchBody([row]));
		expect(again.body?.results[0]?.status).toBe("duplicate");
		expect(again.body?.results[0]?.result).toEqual({
			applied: true,
			key: "bodyColor",
		});
		expect(await GameCosmeticsModel.countDocuments({ steamId: A })).toBe(1);
	});
});
