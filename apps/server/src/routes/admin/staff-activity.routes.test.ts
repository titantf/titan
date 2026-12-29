// The owner's activity overview (GET /api/admin/staff/activity, #242): owners
// only, one period at a time, and only numbers that come from real rows.
//   cd apps/server && bun test src/routes/admin/staff-activity.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AdminXpSource } from "@hype/contracts/admin-xp";
import type {
	StaffActivity,
	StaffActivityMember,
} from "@hype/contracts/staff-activity";
import type { StaffProfileView } from "@hype/contracts/staff-profile";
import type { ServerLogStatus } from "@hype/db";

import {
	type Cast,
	call,
	db,
	errorCode,
	inDays,
	makeUser,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-people-harness";

const PATH = "/api/admin/staff/activity";

let cast: Cast;
let seq = 0;

/** One Team XP row, `daysAgo` old. */
const act = (
	user: TestUser,
	source: AdminXpSource,
	daysAgo: number,
	kind: "grant" | "revoke" = "grant",
	event?: string
) => {
	seq += 1;
	const sourceId = event ?? `test-${seq}`;
	return db.AdminXpEventModel.create({
		createdAt: inDays(-daysAgo),
		key: `${source}:${sourceId}:${kind}`,
		kind,
		source,
		sourceId,
		userId: user.id,
		// A repeat on the same player pays nothing and still is an action.
		xp: kind === "grant" ? 0 : -5,
	});
};

const followUp = (
	user: TestUser,
	status: ServerLogStatus,
	message = "banned a player"
) =>
	db.ServerLogModel.create({
		actorId: user.id,
		createdAt: inDays(-90),
		message,
		status,
	});

const session = (user: TestUser, daysAgo: number, seconds: number) =>
	db.ServerDisconnectModel.create({
		createdAt: inDays(-daysAgo),
		sessionTime: seconds,
		steamId: user.steamId,
	});

async function overview(query = ""): Promise<StaffActivity> {
	const res = await call("GET", `${PATH}${query}`, { user: cast.root });
	expect(res.status).toBe(200);
	return (await res.json()) as StaffActivity;
}

async function rowOf(user: TestUser, query = ""): Promise<StaffActivityMember> {
	const row = (await overview(query)).items.find((m) => m.id === user.id);
	if (!row) {
		throw new Error(`${user.name} is not in the overview`);
	}
	return row;
}

beforeAll(async () => {
	cast = await setUpCast();
	const { admin, member, mod } = cast;
	await Promise.all([
		act(mod, "ban", 1),
		act(mod, "ban", 2),
		act(mod, "ban", 20),
		act(mod, "mute", 1),
		act(mod, "gag", 3),
		act(mod, "report", 10),
		act(mod, "ban", 40),
		// Not actions: a take-back, time on servers, a day on Discord.
		act(mod, "ban", 1, "revoke"),
		act(mod, "server_time", 0),
		act(mod, "discord_activity", 0),
		act(admin, "event", 45),
		// Rows of somebody who is not on the team any more.
		act(member, "ban", 1),
		// 1.5 hours this week, 2 more this month, and an old session.
		session(mod, 2, 3600),
		session(mod, 2.01, 1800),
		session(mod, 15, 7200),
		session(mod, 60, 36_000),
		// A broken row: a day never has more than 24 hours.
		session(admin, 3, 500_000),
		followUp(mod, "required"),
		followUp(mod, "rejected"),
		followUp(mod, "not_accepted"),
		followUp(mod, "submitted"),
		followUp(mod, "optional"),
		followUp(mod, "none"),
		followUp(mod, "required", "<> rated koth_harvest 5 stars"),
	]);
}, 120_000);
afterAll(tearDown);

describe("who can read it", () => {
	test("signed out, players, moderators and admins are refused", async () => {
		const signedOut = await call("GET", PATH);
		expect(signedOut.status).toBe(401);
		const answers = await Promise.all(
			[cast.member, cast.mod, cast.admin].flatMap((user) =>
				["", "?days=30"].map(async (query) => {
					const res = await call("GET", `${PATH}${query}`, { user });
					return { body: await res.text(), status: res.status };
				})
			)
		);
		expect(answers).toHaveLength(6);
		for (const { body, status } of answers) {
			expect(status).toBe(403);
			expect(body).not.toContain("items");
		}
	});

	test("an owner gets everyone on the team, also who did nothing", async () => {
		const { items } = await overview();
		expect(new Set(items.map((m) => m.id))).toEqual(
			new Set([cast.admin.id, cast.mod.id, cast.root.id])
		);
		const { actions, followups, hours, lastActionAt, total } = await rowOf(
			cast.root
		);
		expect({ followups, hours, lastActionAt, total }).toEqual({
			followups: { review: 0, waiting: 0 },
			hours: 0,
			lastActionAt: null,
			total: 0,
		});
		expect(Object.values(actions).every((n) => n === 0)).toBe(true);
	});
});

describe("the period", () => {
	test("is 7 days unless asked for 30, and nothing else", async () => {
		expect((await overview()).days).toBe(7);
		expect((await overview("?days=7")).days).toBe(7);
		expect((await overview("?days=30")).days).toBe(30);
		const refused = await Promise.all(
			["0", "14", "365", "all"].map(async (days) => {
				const res = await call("GET", `${PATH}?days=${days}`, {
					user: cast.root,
				});
				return { code: await errorCode(res), status: res.status };
			})
		);
		expect(refused).toEqual(
			new Array(4).fill({ code: "VALIDATION_ERROR", status: 400 })
		);
	});

	test("counts the actions in it by type", async () => {
		const week = await rowOf(cast.mod);
		expect(week.actions).toMatchObject({ bans: 2, mutes: 2, tickets: 0 });
		expect(week.total).toBe(4);
		const month = await rowOf(cast.mod, "?days=30");
		expect(month.actions).toMatchObject({ bans: 3, mutes: 2, tickets: 1 });
		expect(month.total).toBe(6);
	});

	test("counts a silence once, not as a mute and a gag", async () => {
		// One `admin.log` event, two rows (services/admin-xp/hooks-comms.ts).
		const silencer = await makeUser("mod");
		await act(silencer, "mute", 1, "grant", "silence-1");
		await act(silencer, "gag", 1, "grant", "silence-1");
		await act(silencer, "gag", 2);
		const { actions, total } = await rowOf(silencer);
		expect({ mutes: actions.mutes, total }).toEqual({ mutes: 2, total: 2 });
		const res = await call("GET", `/api/admin/staff-profile/${silencer.id}`, {
			user: cast.root,
		});
		expect(res.status).toBe(200);
		const { counts } = (await res.json()) as StaffProfileView;
		expect(counts.actions).toEqual({ previous: 0, value: 2 });
	});

	test("adds up the hours in it, at most 24 a day", async () => {
		expect((await rowOf(cast.mod)).hours).toBe(1.5);
		expect((await rowOf(cast.mod, "?days=30")).hours).toBe(3.5);
		expect((await rowOf(cast.admin)).hours).toBe(24);
	});
});

describe("whatever the period", () => {
	test("the last action is the newest ever, and not time on servers", async () => {
		const { lastActionAt, total } = await rowOf(cast.admin);
		expect(total).toBe(0);
		const age = Date.now() - new Date(lastActionAt ?? 0).getTime();
		expect(Math.round(age / 86_400_000)).toBe(45);
		const mod = await rowOf(cast.mod);
		const modAge = Date.now() - new Date(mod.lastActionAt ?? 0).getTime();
		expect(Math.round(modAge / 86_400_000)).toBe(1);
	});

	test("follow-ups stay until they are answered", async () => {
		const { followups } = await rowOf(cast.mod);
		expect(followups).toEqual({ review: 1, waiting: 3 });
	});

	test("somebody without a SteamID has no hours, not zero", async () => {
		await db.UserModel.updateOne(
			{ _id: cast.admin.id },
			{ $unset: { steamId: 1 } }
		);
		expect((await rowOf(cast.admin)).hours).toBeNull();
	});
});
