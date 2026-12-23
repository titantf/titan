// HTTP checks of the role levels on the admin player page
// (/api/admin/users/:id/levels, #1431): role gates, validation, the staff log,
// and that a level set by hand is a minimum the count can still raise.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	GamePlayerSocialModel,
	IdempotencyRecordModel,
	mongoose,
	ProfileModel,
	RoleLevelModel,
	ServerLogModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { roleTitleSyncsSettled } = await import(
	"../../services/titles/role-sync-soon"
);
const { shownRoleLevelsOf, titleRoleHolders } = await import(
	"../../services/titles/role-levels"
);

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let seq = 0;
async function makeUser(role: string): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_410_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		name: `${role}-${seq}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (method: string, path: string, user: TestUser, body?: unknown) => {
	const headers: Record<string, string> = {
		cookie: user.cookie,
		origin: ORIGIN,
	};
	if (method !== "GET") {
		headers["idempotency-key"] = randomUUID();
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

interface LevelsBody {
	roles: {
		byHand: { level: number; reason: string; setBy: { id: string } } | null;
		counted: number;
		level: number;
		role: string;
	}[];
}
const levelOf = async (res: Response, role: string) =>
	((await res.json()) as LevelsBody).roles.find((r) => r.role === role);

let mod: TestUser;
let admin: TestUser;
let root: TestUser;
let member: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			IdempotencyRecordModel,
			GamePlayerSocialModel,
			RoleLevelModel,
			ServerLogModel,
		].map((m) => m.init())
	);
	mod = await makeUser("mod");
	admin = await makeUser("admin");
	root = await makeUser("root");
	member = await makeUser("user");
}, 60_000);

afterAll(async () => {
	await roleTitleSyncsSettled();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("admin role levels", () => {
	const path = (u: TestUser) => `/api/admin/users/${u.id}/levels`;
	const body = { level: 3, reason: "Runs the community nights" };

	test("staff read them, a member cannot; only root sets one", async () => {
		expect((await call("GET", path(member), member)).status).toBe(403);
		const read = await call("GET", path(member), mod);
		expect(read.status).toBe(200);
		expect(((await read.json()) as LevelsBody).roles).toEqual(
			["contributor", "donor", "hero", "youtube", "twitch"].map((role) => ({
				byHand: null,
				counted: 0,
				level: 0,
				role,
			}))
		);
		for (const staff of [mod, admin]) {
			// biome-ignore lint/performance/noAwaitInLoops: two calls, one after the other
			const res = await call("PUT", `${path(member)}/hero`, staff, body);
			expect(res.status).toBe(403);
		}
	});

	test("refuses no reason, an unknown role or level, and yourself", async () => {
		const hero = `${path(member)}/hero`;
		const statusOf = async (url: string, input: unknown) =>
			(await call("PUT", url, root, input)).status;
		expect(await statusOf(hero, { level: 3 })).toBe(400);
		expect(await statusOf(hero, { ...body, level: 6 })).toBe(400);
		expect(await statusOf(`${path(member)}/admin`, body)).toBe(400);
		expect(await statusOf(`${path(root)}/hero`, body)).toBe(400);
		expect(await RoleLevelModel.countDocuments()).toBe(0);
	});

	test("root sets, changes and takes away a level, each in the staff log", async () => {
		const hero = `${path(member)}/hero`;
		const set = await call("PUT", hero, root, body);
		expect(set.status).toBe(200);
		expect(await levelOf(set, "hero")).toMatchObject({
			byHand: { level: 3, reason: body.reason, setBy: { id: root.id } },
			counted: 0,
			level: 3,
		});
		expect(await shownRoleLevelsOf(member.id)).toEqual([
			{ level: 3, role: "hero" },
		]);
		const holders = await titleRoleHolders();
		expect(holders.map(([id, key]) => [String(id), key])).toEqual([
			[member.id, "hero"],
		]);

		const lower = await call("PUT", hero, root, { ...body, level: 2 });
		expect((await levelOf(lower, "hero"))?.level).toBe(2);

		const taken = await call("DELETE", hero, root, { reason: "Stepped down" });
		expect(taken.status).toBe(200);
		expect(await levelOf(taken, "hero")).toMatchObject({
			byHand: null,
			level: 0,
		});
		const again = await call("DELETE", hero, root, { reason: "Stepped down" });
		expect(again.status).toBe(404);

		const logs = await ServerLogModel.find({ actorId: root.id }).lean();
		const text = logs.map((l) => l.message).join("\n");
		expect(text).toContain(
			`set the Hero level of "${member.steamId}" to 3, Guardian (${body.reason})`
		);
		expect(text).toContain("to 2, Defender (was 3)");
		expect(text).toContain(
			`took away the Hero level of "${member.steamId}" (was 2, Defender) (Stepped down)`
		);
	});

	test("the count raises a hand-set level and stays when it is taken away", async () => {
		await GamePlayerSocialModel.create({
			creator: { twitch: "titan_live" },
			steamId: member.steamId,
		});
		const counted = await call("GET", path(member), mod);
		expect(await levelOf(counted, "twitch")).toMatchObject({
			byHand: null,
			counted: 1,
			level: 1,
		});
		const twitch = `${path(member)}/twitch`;
		const set = await call("PUT", twitch, root, { ...body, level: 4 });
		expect(await levelOf(set, "twitch")).toMatchObject({
			counted: 1,
			level: 4,
		});
		const taken = await call("DELETE", twitch, root, { reason: "By mistake" });
		expect(await levelOf(taken, "twitch")).toMatchObject({
			byHand: null,
			level: 1,
		});
	});
});
