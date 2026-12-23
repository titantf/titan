// Store domain suite, cheat codes (`store.use` of an Item_CheatCode_* unit):
// personal codes stack up to an hour, shared codes run one per server with a
// cooldown and the `cheats` sections, refused units are kept. The rest of the
// store domain is in store.test.ts; shared fixtures in test-kit.ts.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { CheatCodeModel, GameServerModel, InventoryItemModel } from "@hype/db";
import type { EventResult, StoreUseResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	give,
	join,
	only,
	owned,
	profileOf,
	resetStore,
	STORE_MODELS,
	seedItems,
} from "./test-kit";

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

/* --------------------------------- cheat codes ----------------------------- */

const HELIUM = 7001;
const PYROLAND = 7002;
const MOONWALK = 7003;
const BIGHEADS = 7004;
const CHEAT_UNKNOWN = 7005;
const CHEAT_WRONG_TYPE = 7006;
const SHARED_COOLDOWN_RE = /in \d+ seconds/;

async function seedCheats() {
	return await seedItems([
		{ function: "Item_CheatCode_helium", legacyId: HELIUM, price: 40 },
		{ function: "Item_CheatCode_pyroland", legacyId: PYROLAND, price: 40 },
		// the key is matched case-insensitively
		{ function: "Item_CheatCode_MOONWALK", legacyId: MOONWALK, price: 100 },
		{ function: "Item_CheatCode_bigheads", legacyId: BIGHEADS, price: 100 },
		{ function: "Item_CheatCode_nope", legacyId: CHEAT_UNKNOWN, price: 40 },
		{
			function: "Item_CheatCode_disco",
			legacyId: CHEAT_WRONG_TYPE,
			price: 40,
			type: "Consumable",
		},
	]);
}

// a rejected event has no result
const cheatOf = (r: EventResult) =>
	(r.result as StoreUseResult | undefined)?.cheat;

describe("store.use cheat codes", () => {
	test("personal: starts, extends by its seconds, caps at 3600 s, a second key runs too", async () => {
		const ids = await seedCheats();
		const sim = await createSimServer(app);
		await join(sim, A, 0, sim.now() - 60);
		// The server drops a player's action after 20 s; the rest is inside the clock skew.
		const t0 = sim.now() - 10;
		const helium = await give(A, ids.get(HELIUM), 5);
		const [pyro] = await give(A, ids.get(PYROLAND));
		const rows = [...helium, pyro].map((inventoryId, i) =>
			sim.emit(
				"store.use",
				A,
				{ inventoryId },
				{ immediate: true, occurredAt: t0 + i * 6 }
			)
		);
		const { results } = await sim.flush();
		const out = rows.map((row) => only(results, sim, row.seq));
		expect(out.map((o) => o.status)).toEqual([
			"applied",
			"applied",
			"applied",
			"applied",
			"rejected",
			"applied",
		]);
		expect(out[4]?.code).toBe("CHEAT_CAPPED");
		const [first, second, , fourth] = out.map(cheatOf);
		expect(first).toMatchObject({
			extended: false,
			key: "helium",
			kind: "personal",
			name: "Helium",
		});
		expect((out[0]?.result as StoreUseResult | undefined)?.kind).toBe(
			"cheatCode"
		);
		expect(second?.extended).toBe(true);
		expect((fourth?.expiresAt ?? 0) - (first?.expiresAt ?? 0)).toBe(2700);
		// four helium units used, the capped one kept
		expect(await owned(A, ids.get(HELIUM))).toBe(1);
		expect(await owned(A, ids.get(PYROLAND))).toBe(0);
		const docs = await CheatCodeModel.find({ kind: "personal" })
			.sort({ key: 1 })
			.lean();
		expect(docs.map((d) => [d.key, d.seconds])).toEqual([
			["helium", 3600],
			["pyroland", 900],
		]);
		const pyroland = cheatOf(out[5] as EventResult);
		expect(pyroland?.key).toBe("pyroland");
		const snap = await sim.snapshot(A, { sections: ["cheats"] });
		const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
		expect(sections.cheats).toEqual({
			items: [
				{ expiresAt: fourth?.expiresAt, key: "helium" },
				{ expiresAt: pyroland?.expiresAt, key: "pyroland" },
			],
		});
	});

	test("shared: consumed exactly once, one per server, 600 s cooldown, server section", async () => {
		const ids = await seedCheats();
		const sim = await createSimServer(app);
		await join(sim, A);
		await join(sim, B);
		const [moon] = await give(A, ids.get(MOONWALK));
		await give(B, ids.get(BIGHEADS), 2);
		const first = sim.emit(
			"store.use",
			A,
			{ inventoryId: moon as string, sharedCheats: true },
			{ immediate: true }
		);
		const r1 = await sim.flush({ concurrent: 3 });
		expect(["applied", "duplicate"]).toContain(
			only(r1.results, sim, first.seq).status
		);
		expect(cheatOf(only(r1.results, sim, first.seq))).toMatchObject({
			key: "moonwalk",
			kind: "shared",
		});
		expect(await owned(A, ids.get(MOONWALK))).toBe(0);
		expect(await CheatCodeModel.countDocuments({ kind: "shared" })).toBe(1);

		const bigheads = async () => {
			const p = await profileOf(B);
			const row = await InventoryItemModel.findOne({
				itemId: ids.get(BIGHEADS),
				userId: p?.userId,
			}).lean();
			const ev = sim.emit(
				"store.use",
				B,
				{ inventoryId: String(row?._id) },
				{ immediate: true }
			);
			const { results } = await sim.flush();
			return only(results, sim, ev.seq);
		};
		expect((await bigheads()).code).toBe("SHARED_ACTIVE");

		// ended 100 s ago: still inside the 600 s pause
		await CheatCodeModel.updateMany(
			{ kind: "shared" },
			{ $set: { expiresAt: new Date(Date.now() - 100_000) } }
		);
		const paused = await bigheads();
		expect(paused.code).toBe("SHARED_COOLDOWN");
		expect(paused.message ?? "").toMatch(SHARED_COOLDOWN_RE);
		expect(await owned(B, ids.get(BIGHEADS))).toBe(2);

		await CheatCodeModel.updateMany(
			{ kind: "shared" },
			{ $set: { expiresAt: new Date(Date.now() - 601_000) } }
		);
		const started = await bigheads();
		expect(started.status).toBe("applied");
		const cheat = cheatOf(started);
		expect(cheat?.key).toBe("bigheads");
		expect(await owned(B, ids.get(BIGHEADS))).toBe(1);

		const boot = (await (await sim.request("GET", "/bootstrap")).json()) as {
			sections: {
				cheats: {
					cooldownUntil: number;
					shared: { expiresAt: number; key: string; steamId: string };
				};
			};
		};
		expect(boot.sections.cheats.shared).toMatchObject({
			expiresAt: cheat?.expiresAt,
			key: "bigheads",
			steamId: B,
		});
		expect(boot.sections.cheats.cooldownUntil).toBe(
			(cheat?.expiresAt ?? 0) + 600
		);
	});

	test("disabled shared codes, unknown keys and wrong types are refused and kept", async () => {
		const ids = await seedCheats();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [off, mvm] = await give(A, ids.get(MOONWALK), 2);
		const [unknown] = await give(A, ids.get(CHEAT_UNKNOWN));
		const [wrong] = await give(A, ids.get(CHEAT_WRONG_TYPE));
		const reported = sim.emit(
			"store.use",
			A,
			{ inventoryId: off as string, sharedCheats: false },
			{ immediate: true }
		);
		const u = sim.emit(
			"store.use",
			A,
			{ inventoryId: unknown as string },
			{ immediate: true }
		);
		const w = sim.emit(
			"store.use",
			A,
			{ inventoryId: wrong as string },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, reported.seq).code).toBe("SHARED_DISABLED");
		expect(only(results, sim, u.seq).code).toBe("NOT_USABLE");
		expect(only(results, sim, w.seq).code).toBe("NOT_USABLE");

		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { tags: ["mvm"] } }
		);
		const tagged = sim.emit(
			"store.use",
			A,
			{ inventoryId: mvm as string },
			{ immediate: true }
		);
		const r2 = await sim.flush();
		expect(only(r2.results, sim, tagged.seq).code).toBe("SHARED_DISABLED");
		expect(await owned(A, ids.get(MOONWALK))).toBe(2);
		expect(await owned(A, ids.get(CHEAT_UNKNOWN))).toBe(1);
		expect(await owned(A, ids.get(CHEAT_WRONG_TYPE))).toBe(1);
		expect(await CheatCodeModel.countDocuments()).toBe(0);
	});
});
