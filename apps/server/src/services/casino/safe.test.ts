// Break the Safe economy tests (local replica set, this process's shared hype_test_server_p<pid> database).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	CasinoCounterModel,
	GameServerModel,
	LedgerEntryModel,
	RconCommandModel,
	SAFE_RULES,
	SafeAttemptModel,
	SafeModel,
} from "@hype/db";

import { ensureActiveSafe, safeHash, tickSafe, tryCode } from "./safe";
import { verifySafe } from "./safe-reads";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
} from "./test-helpers";

const PUBLIC_SEED_RE = /^\d{10}$/u;

setupTestDb("safe");
beforeEach(clearCollections);

const activeSafeWithCode = async () => {
	const safe = await SafeModel.findById((await ensureActiveSafe())._id)
		.select("+code")
		.lean();
	if (!safe) {
		throw new Error("no safe");
	}
	return safe;
};

describe("break the safe", () => {
	test("commitment hash matches the legacy formula", async () => {
		const safe = await ensureActiveSafe();
		const full = await SafeModel.findById(safe._id)
			.select("+code +serverSeed")
			.lean();
		if (!full) {
			throw new Error("missing");
		}
		expect(full.hash).toBe(
			safeHash(full.serverSeed, full.publicSeed, full.number, full.code)
		);
		expect(full.publicSeed).toMatch(PUBLIC_SEED_RE);
		expect(full.pot).toBe(SAFE_RULES.basePot);
	});

	test("failed try costs 5 coins, adds $3, same code cannot be retried", async () => {
		const user = await makeUser({ luckycoins: 20 });
		const safe = await activeSafeWithCode();
		const wrong = (safe.code + 1) % 10_000;
		const res = await tryCode(user, wrong);
		expect(res.result).toBe("failed");
		expect(res.pot).toBe(SAFE_RULES.basePot + SAFE_RULES.failIncrement);
		expect((await profileOf(user.id))?.luckycoins).toBe(15);
		expect(await codeOf(tryCode(user, wrong))).toBe("CODE_TRIED");
		// Aborted transaction → no coins charged for the rejected retry.
		expect((await profileOf(user.id))?.luckycoins).toBe(15);
		const ledger = await LedgerEntryModel.find({ userId: user.userId }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]?.refId).toBe(String(safe._id));
	});

	test("correct code pays the pot once, spawns the next safe and broadcasts in-game", async () => {
		await GameServerModel.create([
			{ address: "127.0.0.1:27015" },
			{ address: "127.0.0.1:27016", enabled: false },
		]);
		const user = await makeUser({ luckycoins: 10 }, 'Evil"; quit;');
		const safe = await activeSafeWithCode();
		const res = await tryCode(user, safe.code);
		expect(res.result).toBe("unlocked");
		const p = await profileOf(user.id);
		expect(p?.credits).toBe(SAFE_RULES.basePot);
		expect(p?.luckycoins).toBe(5);
		const next = await SafeModel.findOne({ status: "active" }).lean();
		expect(next?.number).toBe(safe.number + 1);
		expect(await verifySafe(safe.hash)).toMatchObject({
			code: safe.code,
			ended: true,
			found: true,
			valid: true,
		});
		const rcon = await RconCommandModel.find({}).lean();
		expect(rcon).toHaveLength(2); // chat + center on the enabled server only
		for (const r of rcon) {
			expect(r.command).not.toContain(";");
			expect(r.command).not.toContain('"');
		}
		expect(rcon.map((r) => r.command.split(" ")[0]).sort()).toEqual([
			"sm_ga_center",
			"sm_ga_chat",
		]);
	});

	test("concurrency: 10 parallel tries with coins for 1 → exactly 1 charged", async () => {
		const user = await makeUser({ luckycoins: 5 });
		const safe = await activeSafeWithCode();
		const codes = Array.from(
			{ length: 10 },
			(_, i) => (safe.code + 1 + i) % 10_000
		);
		const results = await Promise.all(
			codes.map((c) => codeOf(tryCode(user, c)))
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(
			results.filter((r) => r !== "OK").every((r) => r === "INSUFFICIENT")
		).toBe(true);
		expect((await profileOf(user.id))?.luckycoins).toBe(0);
		expect(await SafeAttemptModel.countDocuments({})).toBe(1);
	});

	test("concurrency: two winners of the same code → one payout", async () => {
		const [a, b] = await Promise.all([
			makeUser({ luckycoins: 5 }),
			makeUser({ luckycoins: 5 }),
		]);
		const safe = await activeSafeWithCode();
		const results = await Promise.all([
			codeOf(tryCode(a, safe.code, String(safe._id))),
			codeOf(tryCode(b, safe.code, String(safe._id))),
		]);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		const credits = [
			(await profileOf(a.id))?.credits ?? 0,
			(await profileOf(b.id))?.credits ?? 0,
		];
		expect(credits.reduce((x, y) => x + y, 0)).toBe(SAFE_RULES.basePot);
	});

	test("cron tick adds $50-$100 and explodes at $50,000", async () => {
		const safe = await ensureActiveSafe();
		const r = await tickSafe();
		expect(r?.pot).toBeGreaterThanOrEqual(SAFE_RULES.basePot + 5000);
		expect(r?.pot).toBeLessThanOrEqual(SAFE_RULES.basePot + 10_000);
		await SafeModel.updateOne(
			{ _id: safe._id },
			{ $set: { pot: SAFE_RULES.explodeAt - 1000 } }
		);
		const boom = await tickSafe();
		expect(boom?.exploded).toBe(true);
		expect((await SafeModel.findById(safe._id).lean())?.status).toBe(
			"exploded"
		);
		expect(await SafeModel.countDocuments({ status: "active" })).toBe(1);
	});

	test("after a legacy import the next safe number skips past the imported ones", async () => {
		// Imported history up to #500, counter never seeded (fresh import).
		await SafeModel.create({
			code: 1,
			endedAt: new Date(),
			hash: "x".repeat(64),
			legacyId: 500,
			number: 500,
			publicSeed: "0101010101",
			serverSeed: "s",
			startedAt: new Date(),
			status: "unlocked",
		});
		expect(await CasinoCounterModel.countDocuments({})).toBe(0);
		const first = await ensureActiveSafe();
		expect(first.number).toBe(501);
		// Unlock → spawnSafe inside the win transaction must not collide either.
		const user = await makeUser({ luckycoins: 5 });
		const safe = await activeSafeWithCode();
		expect((await tryCode(user, safe.code)).result).toBe("unlocked");
		expect((await SafeModel.findOne({ status: "active" }).lean())?.number).toBe(
			502
		);
	});
});
