// Session management (list / rename / revoke / revoke-others) with two users —
// the ownership filters are the fix for the legacy IDOR — and the Titan+-gated
// and privacy settings writes, through the real app and Better Auth sessions.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AccountModel,
	DeviceSessionModel,
	mongoose,
	ProfileModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface Login {
	cookie: string;
	sessionId: string;
	token: string;
}
interface TestUser extends Login {
	id: string;
	steamId: string;
}

async function login(userId: string): Promise<Login> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		sessionId: String(session.id),
		token: session.token,
	};
}

let seq = 0;
async function makeUser(profile: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `sess-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `sess-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
		...profile,
	});
	return { id: user.id, steamId, ...(await login(user.id)) } as TestUser;
}

const call = (
	method: string,
	path: string,
	as: { cookie: string },
	body?: unknown,
	headers: Record<string, string> = {}
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			cookie: as.cookie,
			origin: ORIGIN,
			...headers,
		},
		method,
	});

const isSignedIn = async (as: { cookie: string }) =>
	(await call("GET", "/api/core/me", as)).status === 200;

const profileOf = (id: string) => ProfileModel.findOne({ userId: id }).lean();

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		SessionModel.init(),
		DeviceSessionModel.init(),
		AccountModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("/api/core/sessions", () => {
	test("list shows only my sessions, marks the current one and never the token", async () => {
		const a = await makeUser();
		const phone = await login(a.id);
		const b = await makeUser();
		const res = await call("GET", "/api/core/sessions", a);
		expect(res.status).toBe(200);
		const raw = await res.text();
		const body = JSON.parse(raw) as {
			items: { current: boolean; id: string }[];
		};
		expect(body.items.map((s) => s.id).sort()).toEqual(
			[a.sessionId, phone.sessionId].sort()
		);
		expect(body.items.find((s) => s.current)?.id).toBe(a.sessionId);
		for (const token of [a.token, phone.token, b.token]) {
			expect(raw).not.toContain(token);
		}
		expect(raw).not.toContain(b.sessionId);
	});

	test("another user's session cannot be renamed or revoked (404) and keeps working", async () => {
		const a = await makeUser();
		const b = await makeUser();
		const rename = await call("PATCH", `/api/core/sessions/${b.sessionId}`, a, {
			name: "pwned",
		});
		expect(rename.status).toBe(404);
		expect(await DeviceSessionModel.countDocuments({ name: "pwned" })).toBe(0);
		const revoke = await call("DELETE", `/api/core/sessions/${b.sessionId}`, a);
		expect(revoke.status).toBe(404);
		expect(await isSignedIn(b)).toBe(true);
	});

	test("renaming my own session stores a cleaned device name", async () => {
		const a = await makeUser();
		const phone = await login(a.id);
		const res = await call(
			"PATCH",
			`/api/core/sessions/${phone.sessionId}`,
			a,
			{ name: "  My   phone " }
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ name: "My phone" });
		const device = await DeviceSessionModel.findOne({
			sessionId: phone.sessionId,
		}).lean();
		expect(device?.name).toBe("My phone");
		expect(String(device?.userId)).toBe(a.id);
	});

	test("a device keeps its own country when another one names it", async () => {
		const pc = await makeUser();
		const phone = await login(pc.id);
		const from = (country: string) => ({ "cf-ipcountry": country });
		const countries = async (as: Login, country: string) => {
			const res = await call(
				"GET",
				"/api/core/sessions",
				as,
				undefined,
				from(country)
			);
			const { items } = (await res.json()) as {
				items: { country: string; id: string }[];
			};
			return new Map(items.map((item) => [item.id, item.country]));
		};
		const path = `/api/core/sessions/${phone.sessionId}`;
		const named = await call("PATCH", path, pc, { name: "Phone" }, from("DE"));
		expect(named.status).toBe(200);
		const onPc = await countries(pc, "DE");
		expect(onPc.get(pc.sessionId)).toBe("DE");
		// Nobody knows yet where the phone is.
		expect(onPc.get(phone.sessionId)).toBe("");

		const onPhone = await countries(phone, "FR");
		expect(onPhone.get(phone.sessionId)).toBe("FR");
		expect(onPhone.get(pc.sessionId)).toBe("DE");
		// The first country stays.
		expect((await countries(phone, "NL")).get(phone.sessionId)).toBe("FR");
	});

	test("the game's browser and the launcher go by their own names", async () => {
		const a = await makeUser();
		const ctx = await auth.$context;
		const open = async (fields: Record<string, unknown>) =>
			String(
				(await ctx.internalAdapter.createSession(a.id, true, fields, true)).id
			);
		const inGame = await open({
			expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
			scope: "game-motd",
			userAgent:
				"Mozilla/5.0 (Windows; U; Windows NT 10.0; en-US; Valve Source Client/0; ) AppleWebKit/537.36 Chrome/126.0.6478.183 Safari/537.36",
		});
		const launcher = await open({ userAgent: "TitanDesktop/1.4.0" });
		// A row from before the launcher had a name.
		await DeviceSessionModel.create({
			browser: "Unknown Browser",
			os: "Unknown OS",
			sessionId: launcher,
			userId: a.id,
		});
		const res = await call("GET", "/api/core/sessions", a);
		const { items } = (await res.json()) as {
			items: { browser: string; id: string; os: string }[];
		};
		const named = new Map(items.map((s) => [s.id, `${s.browser}|${s.os}`]));
		expect(named.get(inGame)).toBe("Steam MOTD|Windows 10/11");
		expect(named.get(launcher)).toBe("Titan Launcher|desktop");
	});

	test("revoking my own session signs that device out", async () => {
		const a = await makeUser();
		const phone = await login(a.id);
		expect(await isSignedIn(phone)).toBe(true);
		const res = await call(
			"DELETE",
			`/api/core/sessions/${phone.sessionId}`,
			a
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ current: false, revoked: true });
		expect(await isSignedIn(phone)).toBe(false);
		expect(await isSignedIn(a)).toBe(true);
		expect(
			(await call("DELETE", `/api/core/sessions/${phone.sessionId}`, a)).status
		).toBe(404);
	});

	test("revoke-others removes every other session + device row, keeps the current one and other users'", async () => {
		const a = await makeUser();
		const phone = await login(a.id);
		const laptop = await login(a.id);
		const b = await makeUser();
		// Device rows for every session (created lazily by list/rename).
		await call("PATCH", `/api/core/sessions/${phone.sessionId}`, a, {
			name: "phone",
		});
		await call("PATCH", `/api/core/sessions/${laptop.sessionId}`, a, {
			name: "laptop",
		});
		await call("GET", "/api/core/sessions", a);
		await call("GET", "/api/core/sessions", b);

		const res = await call("POST", "/api/core/sessions/revoke-others", a);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ revoked: 2 });
		expect(await isSignedIn(phone)).toBe(false);
		expect(await isSignedIn(laptop)).toBe(false);
		expect(await isSignedIn(a)).toBe(true);
		expect(await isSignedIn(b)).toBe(true);
		expect(
			(await SessionModel.find({ userId: a.id }).lean()).map((s) =>
				String(s._id)
			)
		).toEqual([a.sessionId]);
		expect(
			await DeviceSessionModel.countDocuments({
				sessionId: { $in: [phone.sessionId, laptop.sessionId] },
			})
		).toBe(0);
		expect(
			await DeviceSessionModel.countDocuments({ sessionId: a.sessionId })
		).toBe(1);
		expect(
			await DeviceSessionModel.countDocuments({ sessionId: b.sessionId })
		).toBe(1);
	});

	test("requires a signed-in user", async () => {
		const res = await app.request("/api/core/sessions");
		expect(res.status).toBe(401);
	});
});

describe("/api/core/settings", () => {
	const plusUntil = () => new Date(Date.now() + 30 * 24 * 3600 * 1000);

	test("MvM auto-upgrade shows on until the player turns it off (#1327)", async () => {
		const untouched = await makeUser();
		// The database default of an older release: stored, but nobody chose it.
		const filledIn = await makeUser({
			gameSettings: { mvmAutoUpgrade: false },
		});
		const shown = async (user: TestUser) => {
			const res = await call("GET", "/api/core/settings", user);
			expect(res.status).toBe(200);
			const { game } = (await res.json()) as {
				game: { mvmAutoUpgrade: boolean };
			};
			return game.mvmAutoUpgrade;
		};
		expect(await shown(untouched)).toBe(true);
		expect(await shown(filledIn)).toBe(true);
		const res = await call("PATCH", "/api/core/settings/game", untouched, {
			mvmAutoUpgrade: false,
		});
		expect(res.status).toBe(200);
		expect(await shown(untouched)).toBe(false);
	});

	test("the trade link has the saved key, also after an empty one (#4370)", async () => {
		const user = await makeUser({ secretKey: "" });
		const res = await call("GET", "/api/core/settings", user);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { privacy: { tradeSecret: string } };
		const saved = await ProfileModel.findOne({ userId: user.id })
			.select("+secretKey")
			.lean<{ secretKey?: string }>();
		expect(body.privacy.tradeSecret).toHaveLength(8);
		expect(saved?.secretKey).toBe(body.privacy.tradeSecret);
	});

	test("PATCH /plus without Titan+ → 403 and nothing written", async () => {
		const a = await makeUser();
		const expired = await makeUser({ plusUntil: new Date(Date.now() - 1000) });
		for (const user of [a, expired]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			const res = await call("PATCH", "/api/core/settings/plus", user, {
				customTitle: "Boss",
			});
			expect(res.status).toBe(403);
			const profile = await profileOf(user.id);
			expect(profile?.customTitle ?? "").toBe("");
			expect(profile?.plusUpdatedAt?.customTitle ?? null).toBeNull();
		}
	});

	test("without Titan+ a banner and a profile URL can be taken off (#6478)", async () => {
		const a = await makeUser({
			background: "https://titan.tf/banner.png",
			customUrl: `kept${seq}`,
			plusUntil: new Date(Date.now() - 1000),
		});
		const save = async (body: Record<string, string>) =>
			(await call("PATCH", "/api/core/settings/plus", a, body)).status;
		expect(await save({})).toBe(403);
		expect(await save({ customUrl: "another" })).toBe(403);
		expect(await save({ background: "", customTitle: "" })).toBe(403);
		expect((await profileOf(a.id))?.background).not.toBe("");
		expect(await save({ background: "" })).toBe(200);
		expect(await save({ customUrl: "" })).toBe(200);
		const profile = await profileOf(a.id);
		expect(profile?.background).toBe("");
		expect(profile?.customUrl ?? null).toBeNull();
	});

	test("each Plus key write stamps only its own plusUpdatedAt.<key>", async () => {
		const a = await makeUser({ plusUntil: plusUntil() });
		const t0 = Date.now();
		const first = await call("PATCH", "/api/core/settings/plus", a, {
			customTitle: "Boss",
			trailColor: "#00ff00",
		});
		expect(first.status).toBe(200);
		let profile = await profileOf(a.id);
		expect(profile?.customTitle).toBe("Boss");
		expect(profile?.trailColor).toBe("00FF00");
		const titleAt = profile?.plusUpdatedAt?.customTitle?.getTime() ?? 0;
		expect(titleAt).toBeGreaterThanOrEqual(t0);
		expect(profile?.plusUpdatedAt?.trailColor?.getTime()).toBe(titleAt);
		expect(profile?.plusUpdatedAt?.trailType ?? null).toBeNull();
		expect(profile?.plusUpdatedAt?.customTitleColor ?? null).toBeNull();

		await new Promise((resolve) => setTimeout(resolve, 5));
		const second = await call("PATCH", "/api/core/settings/plus", a, {
			trailType: 2,
		});
		expect(second.status).toBe(200);
		profile = await profileOf(a.id);
		expect(profile?.trailType).toBe(2);
		expect(profile?.plusUpdatedAt?.trailType?.getTime()).toBeGreaterThan(
			titleAt
		);
		expect(profile?.plusUpdatedAt?.customTitle?.getTime()).toBe(titleAt);
	});

	test("a customUrl taken by someone else → 409; empty clears mine", async () => {
		const a = await makeUser({ plusUntil: plusUntil() });
		const b = await makeUser({ plusUntil: plusUntil() });
		const url = `taken${seq}`;
		expect(
			(await call("PATCH", "/api/core/settings/plus", a, { customUrl: url }))
				.status
		).toBe(200);
		const clash = await call("PATCH", "/api/core/settings/plus", b, {
			customUrl: url,
		});
		expect(clash.status).toBe(409);
		expect((await profileOf(b.id))?.customUrl ?? null).toBeNull();
		expect(
			(await call("PATCH", "/api/core/settings/plus", a, { customUrl: "" }))
				.status
		).toBe(200);
		expect((await profileOf(a.id))?.customUrl ?? null).toBeNull();
		expect(
			(await call("PATCH", "/api/core/settings/plus", b, { customUrl: url }))
				.status
		).toBe(200);
	});

	test("a customUrl that reads as an id → 400, one saved before stays (#4348)", async () => {
		const a = await makeUser({ plusUntil: plusUntil() });
		const save = async (customUrl: string) =>
			(await call("PATCH", "/api/core/settings/plus", a, { customUrl })).status;
		for (const url of ["123", a.steamId, a.id, "me", "ME"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one save at a time
			expect(await save(url)).toBe(400);
		}
		expect((await profileOf(a.id))?.customUrl ?? null).toBeNull();
		await ProfileModel.updateOne({ userId: a.id }, { customUrl: "4242" });
		expect(await save("4242")).toBe(200);
		expect(await save(`4242x${seq}`)).toBe(200);
	});

	test("PATCH /privacy writes only the given flags; a bad trade URL → 400", async () => {
		const a = await makeUser();
		const res = await call("PATCH", "/api/core/settings/privacy", a, {
			privateInventory: true,
		});
		expect(res.status).toBe(200);
		let profile = await profileOf(a.id);
		expect(profile?.settings?.privateInventory).toBe(true);
		expect(profile?.settings?.privateProfile ?? false).toBe(false);
		const bad = await call("PATCH", "/api/core/settings/privacy", a, {
			tradeUrl: "https://evil.example/tradeoffer",
		});
		expect(bad.status).toBe(400);
		profile = await profileOf(a.id);
		expect(profile?.tradeUrl).not.toBe("https://evil.example/tradeoffer");
	});
});
