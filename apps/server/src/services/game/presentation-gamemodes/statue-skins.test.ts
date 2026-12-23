// Statue skins Golden and Ice (#1346, #1487): Titan+ only, one pick per class.
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { ProfileModel } from "@hype/db";
import {
	CosmeticsSectionSchema,
	SKIN_GOLDEN,
	SKIN_ICE,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const PLAYER = "76561198000004321";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function pick(sim: SimServer, value: string) {
	const row = sim.emit("cosmetics.set", PLAYER, {
		class: "scout",
		kind: "skin",
		value,
	});
	const res = await sim.flush();
	const result = res.results.get(sim.eventId(row.seq));
	return result?.code ?? result?.status;
}

test("Golden and Ice need Titan+ and are saved per class", async () => {
	const sim = await createSimServer(app);
	sim.connect(PLAYER, "Name 21");
	await sim.heartbeat();
	await sim.drain();
	expect(await pick(sim, SKIN_GOLDEN)).toBe("PLUS_REQUIRED");
	expect(await pick(sim, SKIN_ICE)).toBe("PLUS_REQUIRED");
	await ProfileModel.updateOne(
		{ steamId: PLAYER },
		{ $set: { plusUntil: new Date(Date.now() + 86_400_000) } }
	);
	expect(await pick(sim, SKIN_GOLDEN)).toBe("applied");
	expect(await pick(sim, SKIN_ICE)).toBe("applied");
	const snap = await sim.snapshot(PLAYER, { sections: ["cosmetics"] });
	const sections = snap.body?.sections as Record<string, unknown> | undefined;
	const body = CosmeticsSectionSchema.parse(sections?.cosmetics);
	expect(body.skins.scout).toBe(SKIN_ICE);
});
