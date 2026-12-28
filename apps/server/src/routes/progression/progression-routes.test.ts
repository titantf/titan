// HTTP-level checks of the progression mutations: the daily claim (gem
// payout) and the admin tooling require an Idempotency-Key, an exact replay
// returns the stored response without paying twice, and concurrent claims with
// distinct keys pay at most once per cooldown window. Contract templates
// and ranks are in progression-contracts-admin.test.ts; the shared harness in
// progression-routes.fixtures.ts.
import { afterEach, describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import type {
	DailiesState,
	DailyClaimResponse,
} from "@hype/contracts/progression";
import { LawModuleModel, LedgerEntryModel, QuestModel } from "@hype/db";

import { STEAM_GROUP_GID } from "../../services/commerce/constants";
import { setSteamGroupReader } from "../../services/commerce/steam-group";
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

describe("GET /dailies", () => {
	test("says when the weekly rewards open again (#4472)", async () => {
		const user = await makeUser();
		const before = Date.now();
		const res = await send("GET", "/dailies", user, null);
		const { weeklyResetsAt } = (await res.json()) as DailiesState;
		const resets = new Date(weeklyResetsAt ?? "");
		expect(resets.getUTCDay()).toBe(1);
		expect(resets.getTime() % 86_400_000).toBe(0);
		expect(resets.getTime()).toBeGreaterThan(before);
		expect(resets.getTime() - before).toBeLessThanOrEqual(7 * 86_400_000);
	});
});

describe("Steam group reward (#154)", () => {
	const STATE = "/dailies/steam-group";
	const CLAIM = "/dailies/steamGroup/claim";
	const steamSays = (gid: string) =>
		setSteamGroupReader(() =>
			Promise.resolve({ response: { groups: [{ gid }], success: true } })
		);

	afterEach(() => setSteamGroupReader(null));

	test("a member claims it; a replay pays nothing more", async () => {
		steamSays(STEAM_GROUP_GID);
		const user = await makeUser({
			plusUntil: new Date(Date.now() + 86_400_000),
		});
		const state = await send("GET", STATE, user, null);
		expect(await state.json()).toEqual({ state: "member" });
		const page = await send("GET", "/dailies", user, null);
		const { tasks } = (await page.json()) as DailiesState;
		const shown = tasks.find((t) => t.key === "steamGroup")?.gems;
		const key = crypto.randomUUID();
		const first = await send("POST", CLAIM, user, {}, { key });
		expect(first.status).toBe(200);
		const { gems } = (await first.json()) as DailyClaimResponse;
		expect(gems).toBe(shown ?? 0);
		const again = await send("POST", CLAIM, user, {}, { key });
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect((await send("POST", CLAIM, user, {})).status).toBe(409);
		expect(await gemsOf(user)).toBe(gems);
	});

	test("not in the group: told so, no reward", async () => {
		steamSays("1");
		const user = await makeUser();
		const state = await send("GET", STATE, user, null);
		expect(await state.json()).toEqual({ state: "not-member" });
		const res = await send("POST", CLAIM, user, {});
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("NOT_IN_GROUP");
		expect(await gemsOf(user)).toBe(0);
	});

	test("Steam down: the page still loads, the claim pays nothing", async () => {
		setSteamGroupReader(() => Promise.reject(new Error("down")));
		const user = await makeUser();
		const state = await send("GET", STATE, user, null);
		expect(state.status).toBe(200);
		expect(await state.json()).toEqual({ state: "unavailable" });
		expect((await send("GET", "/dailies", user, null)).status).toBe(200);
		const res = await send("POST", CLAIM, user, {});
		expect(res.status).toBe(503);
		expect(await codeOf(res)).toBe("STEAM_UNAVAILABLE");
		expect(await gemsOf(user)).toBe(0);
	});
});

describe("admin tooling", () => {
	const quest = {
		description: "Replay quest",
		enabled: true,
		endsAt: null,
		frequency: "normal",
		goal: 5,
		hard: false,
		pay: null,
		startsAt: null,
		task: { code: "kill" },
	};
	const id = "0123456789abcdef01234567";

	test.each(["user", "mod"])("a %s changes no contract", async (role) => {
		const user = await makeUser();
		const answers = await Promise.all([
			send("POST", "/admin/quests", user, quest, { role }),
			send("POST", "/admin/quests/preview", user, quest, { role }),
			send("GET", `/admin/quests/${id}`, user, null, { role }),
			send("PUT", `/admin/quests/${id}`, user, quest, { role }),
			send("PATCH", `/admin/quests/${id}`, user, { enabled: false }, { role }),
			send("DELETE", `/admin/quests/${id}`, user, {}, { role }),
		]);
		expect(answers.map((r) => r.status)).toEqual(answers.map(() => 403));
	});

	test("an objective the game cannot count is refused", async () => {
		const admin = await makeUser();
		const bodies = [
			{ ...quest, task: { code: "win_rounds" } },
			{ ...quest, task: null },
		];
		const answers = await Promise.all(
			bodies.map((body) =>
				send("POST", "/admin/quests", admin, body, { role: "admin" })
			)
		);
		expect(answers.map((r) => r.status)).toEqual([400, 400]);
	});

	test("creating a quest replays instead of creating a duplicate", async () => {
		const admin = await makeUser();
		const key = crypto.randomUUID();
		await LawModuleModel.create({ code: "kill" });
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
