// HTTP checks of /api/me/nav-layout through the real app and Better Auth
// sessions: save, read back on another device, reset, validation and limits,
// and that one account never sees or changes another's layout.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import {
	NAV_LAYOUT_LIMITS,
	NAV_LAYOUT_PATH,
	type NavLayout,
	navLayoutSchema,
	navLayoutsSchema,
} from "@hype/contracts/nav-layout";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	mongoose,
	NavLayoutModel,
	ProfileModel,
	RateLimitModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { NAV_LAYOUT_RATE_LIMITS } = await import("./nav-layout");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface Device {
	cookie: string;
}
interface TestUser extends Device {
	id: string;
}

async function login(userId: string): Promise<Device> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
	};
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_320_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `nav-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `nav-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return { id: user.id, ...(await login(user.id)) };
}

const call = (method: string, path: string, as?: Device, body?: unknown) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(as ? { cookie: as.cookie } : {}),
		},
		method,
	});

const layout = (order: string[], hidden: string[] = []): NavLayout => ({
	sections: [{ hidden, id: "main", order }],
	updatedAt: "2020-01-01T00:00:00.000Z",
	version: 1,
});

const read = async (as: Device) => {
	const res = await call("GET", NAV_LAYOUT_PATH, as);
	expect(res.status).toBe(200);
	return navLayoutsSchema.parse(await res.json());
};

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		SessionModel.init(),
		NavLayoutModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("signed out", () => {
	test("every route is 401", async () => {
		expect((await call("GET", NAV_LAYOUT_PATH)).status).toBe(401);
		expect(
			(await call("PUT", `${NAV_LAYOUT_PATH}/web`, undefined, layout([])))
				.status
		).toBe(401);
		expect((await call("DELETE", `${NAV_LAYOUT_PATH}/web`)).status).toBe(401);
	});
});

describe("save, read, reset", () => {
	test("a new account has no layouts", async () => {
		expect(await read(await makeUser())).toEqual({ launcher: null, web: null });
	});

	test("a save answers the layout with the server's time and reads back on another device", async () => {
		const user = await makeUser();
		const before = Date.now();
		const res = await call(
			"PUT",
			`${NAV_LAYOUT_PATH}/web`,
			user,
			layout(["forum", "chat", "from-a-newer-client"], ["shop"])
		);
		expect(res.status).toBe(200);
		const saved = navLayoutSchema.parse(await res.json());
		expect(saved.sections).toEqual(
			layout(["forum", "chat", "from-a-newer-client"], ["shop"]).sections
		);
		expect(Date.parse(saved.updatedAt)).toBeGreaterThanOrEqual(before - 1000);
		const phone = { ...user, ...(await login(user.id)) };
		expect(await read(phone)).toEqual({ launcher: null, web: saved });
	});

	test("surfaces are separate and a second save replaces the first", async () => {
		const user = await makeUser();
		await call("PUT", `${NAV_LAYOUT_PATH}/web`, user, layout(["a"]));
		await call("PUT", `${NAV_LAYOUT_PATH}/launcher`, user, layout(["home"]));
		await call("PUT", `${NAV_LAYOUT_PATH}/web`, user, layout(["b"], ["c"]));
		const both = await read(user);
		expect(both.web?.sections).toEqual(layout(["b"], ["c"]).sections);
		expect(both.launcher?.sections).toEqual(layout(["home"]).sections);
		expect(await NavLayoutModel.countDocuments({ userId: user.id })).toBe(2);
	});

	test("DELETE resets one surface and says whether there was a layout", async () => {
		const user = await makeUser();
		await call("PUT", `${NAV_LAYOUT_PATH}/web`, user, layout(["a"]));
		await call("PUT", `${NAV_LAYOUT_PATH}/launcher`, user, layout(["b"]));
		const first = await call("DELETE", `${NAV_LAYOUT_PATH}/web`, user);
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ removed: true });
		const again = await call("DELETE", `${NAV_LAYOUT_PATH}/web`, user);
		expect(await again.json()).toEqual({ removed: false });
		const both = await read(user);
		expect(both.web).toBeNull();
		expect(both.launcher?.sections).toEqual(layout(["b"]).sections);
	});

	test("the same save sent twice with one Idempotency-Key is stored once", async () => {
		const user = await makeUser();
		const send = () =>
			app.request(`${NAV_LAYOUT_PATH}/web`, {
				body: JSON.stringify(layout(["x"])),
				headers: {
					"content-type": "application/json",
					"idempotency-key": "7b0f5a52-41c4-4b8e-9d5e-0d6c1f9a2b11",
					origin: ORIGIN,
					cookie: user.cookie,
				},
				method: "PUT",
			});
		const one = await send();
		const two = await send();
		expect([one.status, two.status]).toEqual([200, 200]);
		expect(two.headers.get("idempotent-replayed")).toBe("true");
		expect(await NavLayoutModel.countDocuments({ userId: user.id })).toBe(1);
	});
});

describe("validation", () => {
	test("an unknown surface is 400", async () => {
		const user = await makeUser();
		const res = await call("PUT", `${NAV_LAYOUT_PATH}/phone`, user, layout([]));
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("VALIDATION_ERROR");
		expect(
			(await call("DELETE", `${NAV_LAYOUT_PATH}/phone`, user)).status
		).toBe(400);
	});

	test("bad shapes and sizes are 400 and store nothing", async () => {
		const user = await makeUser();
		const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
		const bodies: unknown[] = [
			{},
			{ ...layout([]), version: 2 },
			{ ...layout([]), sections: "main" },
			layout(["chat", "chat"]),
			layout(["<script>"]),
			layout(["a".repeat(NAV_LAYOUT_LIMITS.idLength + 1)]),
			layout(ids(NAV_LAYOUT_LIMITS.idsPerSection + 1)),
			layout([], ids(NAV_LAYOUT_LIMITS.idsPerSection + 1)),
			{
				...layout([]),
				sections: Array.from(
					{ length: NAV_LAYOUT_LIMITS.sections + 1 },
					(_, i) => ({ hidden: [], id: `s${i}`, order: [] })
				),
			},
			{ ...layout([]), userId: user.id },
		];
		const answers = await Promise.all(
			bodies.map((body) => call("PUT", `${NAV_LAYOUT_PATH}/web`, user, body))
		);
		expect(answers.map((res) => res.status)).toEqual(bodies.map(() => 400));
		expect(await NavLayoutModel.countDocuments({ userId: user.id })).toBe(0);
	});

	test("GET takes no query", async () => {
		const user = await makeUser();
		const res = await call("GET", `${NAV_LAYOUT_PATH}?user=${user.id}`, user);
		expect(res.status).toBe(400);
	});
});

describe("limits", () => {
	test("past the write budget a save is 429 with Retry-After", async () => {
		const user = await makeUser();
		const { key, max } = NAV_LAYOUT_RATE_LIMITS.write;
		await RateLimitModel.create({
			count: max,
			key: `${key}:u:${user.id}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		const res = await call("PUT", `${NAV_LAYOUT_PATH}/web`, user, layout([]));
		expect(res.status).toBe(429);
		expect(res.headers.get("retry-after")).not.toBeNull();
		expect((await call("DELETE", `${NAV_LAYOUT_PATH}/web`, user)).status).toBe(
			429
		);
	});
});

describe("one account per layout", () => {
	test("another account neither sees nor resets it", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await call("PUT", `${NAV_LAYOUT_PATH}/web`, owner, layout(["mine"]));
		expect(await read(other)).toEqual({ launcher: null, web: null });
		const res = await call("DELETE", `${NAV_LAYOUT_PATH}/web`, other);
		expect(await res.json()).toEqual({ removed: false });
		expect((await read(owner)).web?.sections).toEqual(
			layout(["mine"]).sections
		);
	});
});
