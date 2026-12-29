// Withdrawal requirements over HTTP: the player's own list, and the settings
// only admins may read or change, with a reason in the staff log (#1695).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { WITHDRAWAL_DEFAULTS } from "@hype/contracts/withdrawal-limits";
import type { WithdrawalRequirementsResponse } from "@hype/contracts/withdrawal-requirements";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { mongoose, ServerLogModel, UserModel } = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { createTestClient } = await import("../../testing/test-client");
const { setSteamBanReader } = await import(
	"../../services/commerce/steam-bans"
);
const { cleanSteamAnswer } = await import(
	"../../services/commerce/testing/open-withdrawals"
);

const { app, get, makeUser, origin } = await routeHarness();
const call = createTestClient(app, { origin });

const SETTINGS = "/api/admin/withdrawals/settings";
const MINE = "/api/commerce/exchange/requirements";
const CHANGED_LOG =
	/changed withdrawal requirements \(minLevel 25 -> 30\): safer/;

type Player = Awaited<ReturnType<typeof makeUser>>;
let player: Player;
let mod: Player;
let admin: Player;

beforeAll(async () => {
	await resetTestDatabase();
	setSteamBanReader((steamId) => Promise.resolve(cleanSteamAnswer(steamId)));
	player = await makeUser("withdraw-player");
	// The harness makes old accounts; this one signed up today.
	await UserModel.updateOne(
		{ _id: player.id },
		{ $set: { createdAt: new Date() } }
	);
	mod = await makeUser("withdraw-mod", "mod");
	admin = await makeUser("withdraw-admin", "admin");
}, 60_000);

afterAll(async () => {
	setSteamBanReader(null);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const put = (user: Player, body: Record<string, unknown>) =>
	call("PUT", SETTINGS, { body, user });

describe("withdrawal requirements", () => {
	test("a new player sees what is missing; a guest is asked to sign in", async () => {
		expect((await get(MINE)).status).toBe(401);
		const { body, status } = await get<WithdrawalRequirementsResponse>(
			MINE,
			player
		);
		expect(status).toBe(200);
		expect(body.allowed).toBe(false);
		expect(
			body.requirements.filter((r) => r.state !== "met").map((r) => r.key)
		).toEqual(["level", "playtime", "accountAge", "gems"]);
	});

	test("only admins read and change the settings", async () => {
		const statuses = await Promise.all(
			[player, mod].flatMap((user) => [
				get(SETTINGS, user).then((r) => r.status),
				put(user, { ...WITHDRAWAL_DEFAULTS, reason: "nope" }).then(
					(r) => r.status
				),
			])
		);
		expect(statuses).toEqual([403, 403, 403, 403]);
		const { body } = await get(SETTINGS, admin);
		expect(body).toEqual({ ...WITHDRAWAL_DEFAULTS, updatedAt: null });
	});

	test("a change needs a reason and safe numbers, and is logged", async () => {
		const next = { ...WITHDRAWAL_DEFAULTS, minLevel: 30 };
		expect((await put(admin, next)).status).toBe(400);
		expect(
			(await put(admin, { ...next, minLevel: -1, reason: "safer" })).status
		).toBe(400);
		expect(
			(await put(admin, { ...next, minReputation: -1001, reason: "safer" }))
				.status
		).toBe(400);
		expect((await put(admin, { ...next, reason: "safer" })).status).toBe(200);
		const { body } = await get<WithdrawalRequirementsResponse>(MINE, player);
		expect(body.requirements.find((r) => r.key === "level")?.need).toBe(30);
		expect(await ServerLogModel.countDocuments({ message: CHANGED_LOG })).toBe(
			1
		);
		// A form that was open since before then sends only its own number (#5052).
		const minPlayHours = WITHDRAWAL_DEFAULTS.minPlayHours + 1;
		expect((await put(admin, { minPlayHours, reason: "later" })).status).toBe(
			200
		);
		expect((await get(SETTINGS, admin)).body).toMatchObject({
			...next,
			minPlayHours,
		});
	});
});
