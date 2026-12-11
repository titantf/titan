// HTTP-level checks of the progression mutations: the daily claim (gem
// payout) and the admin tooling require an Idempotency-Key, an exact replay
// returns the stored response without paying twice, and concurrent claims with
// distinct keys pay at most once per cooldown window. Contract season tags,
// templates and ranks are in progression-contracts-admin.test.ts; the shared
// harness in progression-routes.fixtures.ts.
import { describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import type { DailyClaimResponse } from "@hype/contracts/progression";
import { LedgerEntryModel, QuestModel } from "@hype/db";

import {
	codeOf,
	gemsOf,
	makeUser,
	send,
	setupProgressionRoutes,
} from "./progression-routes.fixtures";

setupProgressionRoutes();

describe("POST /dailies/:task/claim", () => {
	test("requires an Idempotency-Key", async () => {
		const user = await makeUser();
		const res = await send(
			"POST",
			"/dailies/visit/claim",
			user,
			{},
			{
				key: null,
			}
		);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect(await gemsOf(user)).toBe(0);
	});

	test("exact replay returns the stored response and pays once", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const first = await send("POST", "/dailies/visit/claim", user, {}, { key });
		expect(first.status).toBe(200);
		const body = (await first.json()) as DailyClaimResponse;
		expect(body.gems).toBe(10);
		const again = await send("POST", "/dailies/visit/claim", user, {}, { key });
		expect(again.status).toBe(200);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await again.json()).toEqual(body);
		expect(await gemsOf(user)).toBe(10);
		const ledger = await LedgerEntryModel.find({ userId: user }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]?.refType).toBe("DailyTask");
		expect(ledger[0]?.refId).toStartWith("visit:");
	});

	test("concurrent claims with distinct keys pay once; the rest are ON_COOLDOWN", async () => {
		const user = await makeUser();
		const results = await Promise.all(
			Array.from({ length: 6 }, () =>
				send("POST", "/dailies/visit/claim", user, {})
			)
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		const failed = results.filter((r) => r.status !== 200);
		expect(failed.map((r) => r.status)).toEqual(failed.map(() => 409));
		const codes = await Promise.all(failed.map(codeOf));
		expect(new Set(codes)).toEqual(new Set(["ON_COOLDOWN"]));
		expect(await gemsOf(user)).toBe(10);
	});

	test("a cooldown error carries resetsAt in details", async () => {
		const user = await makeUser({ daily: { visit: new Date() } });
		const res = await send("POST", "/dailies/visit/claim", user, {});
		expect(res.status).toBe(409);
		const body = (await res.json()) as {
			error: { code: string; details?: { resetsAt?: string } };
		};
		expect(body.error.code).toBe("ON_COOLDOWN");
		expect(typeof body.error.details?.resetsAt).toBe("string");
	});
});

describe("admin tooling", () => {
	test("non-admins are rejected", async () => {
		const user = await makeUser();
		const res = await send("POST", "/admin/quests", user, {
			description: "x",
			enabled: true,
			points: 1,
			reward: 1,
		});
		expect(res.status).toBe(403);
	});

	test("creating a quest replays instead of creating a duplicate", async () => {
		const admin = await makeUser();
		const key = crypto.randomUUID();
		const quest = {
			description: "Replay quest",
			enabled: true,
			points: 5,
			reward: 50,
		};
		const first = await send("POST", "/admin/quests", admin, quest, {
			key,
			role: "admin",
		});
		expect(first.status).toBe(201);
		const again = await send("POST", "/admin/quests", admin, quest, {
			key,
			role: "admin",
		});
		expect(again.status).toBe(201);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(
			await QuestModel.countDocuments({ description: "Replay quest" })
		).toBe(1);
	});
});
