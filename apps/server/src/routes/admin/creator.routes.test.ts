// HTTP checks of the creator tag on the admin player page
// (/api/admin/users/:id/creator) and of the sponsorship approval route
// (/api/support/admin/tickets/:number/sponsorship/approve): role gates, the
// rank rule, validation, the staff log and the stored tag.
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
	ServerLogModel,
	SponsorshipRequestModel,
	SupportTicketModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string | null;
}

let seq = 0;
async function makeUser(role: string, withSteam = true): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_400_000_000n + BigInt(seq));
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
	if (withSteam) {
		await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
		await ProfileModel.create({
			name: `${role}-${seq}`,
			steamId,
			userId: user.id,
		});
	}
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId: withSteam ? steamId : null,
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

const json = async <T>(res: Response) => (await res.json()) as T;
interface TagBody {
	steamId: string | null;
	tag: { source: string | null; twitch: string; youtube: string };
}
interface ErrorBody {
	error: { code: string };
}

let mod: TestUser;
let admin: TestUser;
let root: TestUser;
let member: TestUser;
let noSteam: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			IdempotencyRecordModel,
			GamePlayerSocialModel,
			SponsorshipRequestModel,
			SupportTicketModel,
		].map((m) => m.init())
	);
	mod = await makeUser("mod");
	admin = await makeUser("admin");
	root = await makeUser("root");
	member = await makeUser("user");
	noSteam = await makeUser("user", false);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("admin creator tag", () => {
	const path = (u: TestUser) => `/api/admin/users/${u.id}/creator`;

	test("mod reads, cannot edit; a member cannot read", async () => {
		const read = await call("GET", path(member), mod);
		expect(read.status).toBe(200);
		expect(await json<TagBody>(read)).toMatchObject({
			steamId: member.steamId,
			tag: { source: null, twitch: "", youtube: "" },
		});
		expect((await call("GET", path(member), member)).status).toBe(403);
		const edit = await call("PATCH", path(member), mod, { twitch: "x" });
		expect(edit.status).toBe(403);
	});

	test("admin sets and clears handles; each change is in the staff log", async () => {
		const set = await call("PATCH", path(member), admin, {
			twitch: "@titan_live",
			youtube: "TitanClips",
		});
		expect(set.status).toBe(200);
		expect(await json<TagBody>(set)).toMatchObject({
			tag: { source: "admin", twitch: "titan_live", youtube: "TitanClips" },
		});
		const cleared = await call("DELETE", `${path(member)}/twitch`, admin);
		expect(cleared.status).toBe(200);
		expect((await json<TagBody>(cleared)).tag).toMatchObject({
			twitch: "",
			youtube: "TitanClips",
		});
		const social = await GamePlayerSocialModel.findOne({
			steamId: member.steamId,
		}).lean();
		expect(social?.creator).toMatchObject({
			twitch: "",
			youtube: "TitanClips",
		});
		const logs = await ServerLogModel.find({ actorId: admin.id }).lean();
		expect(logs.map((l) => l.message).join("\n")).toContain(
			`set the creator tag of "${member.steamId}": Twitch @titan_live, YouTube @TitanClips (admin)`
		);
		expect(logs.map((l) => l.message).join("\n")).toContain(
			`cleared the Twitch creator tag of "${member.steamId}" (was @titan_live)`
		);
	});

	test("rank rule, self, validation and users without Steam", async () => {
		expect(
			(await call("PATCH", path(root), admin, { youtube: "abc" })).status
		).toBe(403);
		expect(
			(await call("PATCH", path(admin), admin, { youtube: "abc" })).status
		).toBe(400);
		expect(
			(await call("PATCH", path(admin), root, { youtube: "abc" })).status
		).toBe(200);
		const bad = await call("PATCH", path(member), admin, {
			youtube: "{red}spam",
		});
		expect(bad.status).toBe(400);
		expect((await call("PATCH", path(member), admin, {})).status).toBe(400);
		expect(
			(await call("DELETE", `${path(member)}/facebook`, admin)).status
		).toBe(400);
		const none = await call("PATCH", path(noSteam), admin, { youtube: "abc" });
		expect(none.status).toBe(409);
		expect((await json<ErrorBody>(none)).error.code).toBe("NO_STEAM_ID");
		expect(
			await json<TagBody>(await call("GET", path(noSteam), admin))
		).toMatchObject({ steamId: null });
	});
});

describe("sponsorship approval route", () => {
	test("member submits with a handle, mod approves, tag is set", async () => {
		const submitted = await call(
			"POST",
			"/api/support/sponsorships/youtube",
			member,
			{
				description: "Titan payload highlights",
				link: "https://youtu.be/abcdefghijk",
				youtubeHandle: "@TitanClips",
			}
		);
		expect(submitted.status).toBe(201);
		const { number } = await json<{ number: number }>(submitted);
		const base = `/api/support/admin/tickets/${number}/sponsorship`;
		expect((await call("GET", base, member)).status).toBe(403);
		const review = await call("GET", base, mod);
		expect(review.status).toBe(200);
		expect(await json<{ status: string }>(review)).toMatchObject({
			status: "pending",
			youtubeHandle: "TitanClips",
		});
		expect(
			(await call("POST", `${base}/approve`, member, { youtube: "x" })).status
		).toBe(403);
		const approved = await call("POST", `${base}/approve`, mod, {
			youtube: "TitanClipsHD",
		});
		expect(approved.status).toBe(200);
		expect(await json<{ status: string }>(approved)).toMatchObject({
			current: { source: "sponsorship", youtube: "TitanClipsHD" },
			status: "approved",
		});
		const social = await GamePlayerSocialModel.findOne({
			steamId: member.steamId,
		}).lean();
		expect(social?.creator?.youtube).toBe("TitanClipsHD");
		expect(String(social?.creator?.setBy)).toBe(mod.id);
	});
});
