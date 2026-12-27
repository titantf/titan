// A Discord link that comes back in another browser (#786): the real app,
// Better Auth and a stubbed Discord. The browser that started the link keeps
// working; a browser signed in as the same player finishes it; a browser
// with no session signs in first; someone else's session never does.
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_CLIENT_ID = "link-resume-test";
process.env.DISCORD_CLIENT_SECRET = "link-resume-test-secret";

/** Discord's side: "code-<id>" → token "dc-<id>" → Discord user <id>. */
const realFetch = globalThis.fetch;
globalThis.fetch = (async (
	input: string | URL | Request,
	init?: RequestInit
) => {
	const request =
		input instanceof Request
			? new Request(input, init)
			: new Request(String(input), init);
	if (request.url.startsWith("https://discord.com/api/oauth2/token")) {
		const body = new URLSearchParams(await request.text());
		const id = (body.get("code") ?? "").replace("code-", "");
		return Response.json({
			access_token: `dc-${id}`,
			expires_in: 604_800,
			scope: "identify email",
			token_type: "Bearer",
		});
	}
	// better-fetch sends "@me" as "%40me".
	if (decodeURIComponent(request.url) === "https://discord.com/api/users/@me") {
		const id = (request.headers.get("authorization") ?? "").replace(
			"Bearer dc-",
			""
		);
		return Promise.resolve(
			Response.json({
				avatar: null,
				discriminator: "0",
				email: `discord-${id}@example.com`,
				global_name: null,
				id,
				username: `linker${id}`,
				verified: true,
			})
		);
	}
	return realFetch(input, init);
}) as typeof fetch;

const { mongoose, UserModel } = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { OTHER_ACCOUNT_ERROR } = await import("./link-resume");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const AUTH = `${ORIGIN}/api/auth`;
const PAGE = "/settings/connections";

const owner = { cookie: "", id: "" };
const stranger = { cookie: "", id: "" };

async function player(steamId: string, into: typeof owner) {
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: steamId,
			role: "user",
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	into.id = user.id;
	into.cookie = `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}

/** Press Connect: the state, and the state cookie only that browser holds. */
async function startLink() {
	const res = await app.request(`${AUTH}/link-social`, {
		body: JSON.stringify({
			callbackURL: PAGE,
			errorCallbackURL: PAGE,
			provider: "discord",
		}),
		headers: {
			"content-type": "application/json",
			cookie: owner.cookie,
			origin: ORIGIN,
		},
		method: "POST",
	});
	expect(res.status).toBe(200);
	const { url } = (await res.json()) as { url: string };
	const state = new URL(url).searchParams.get("state") ?? "";
	expect(state.length).toBeGreaterThan(0);
	const stateCookie = res.headers
		.getSetCookie()
		.map((line) => line.split(";")[0] ?? "")
		.find((pair) => pair.includes(".state="));
	expect(stateCookie).toBeDefined();
	return { state, stateCookie: stateCookie ?? "" };
}

/** Discord sends the browser back with the code. */
const callback = (discordId: string, state: string, cookie: string) =>
	app.request(
		`${AUTH}/callback/discord?code=code-${discordId}&state=${state}`,
		{ headers: cookie ? { cookie } : {}, redirect: "manual" }
	);

/** The player pressed Cancel at Discord. */
const cancel = (state: string, cookie: string) =>
	app.request(`${AUTH}/callback/discord?error=access_denied&state=${state}`, {
		headers: cookie ? { cookie } : {},
		redirect: "manual",
	});

const discordOwner = (discordId: string) =>
	mongoose.connection
		.collection("account")
		.findOne({ accountId: discordId, providerId: "discord" })
		.then((row) => (row ? String(row.userId) : null));

const errorOf = (res: Response) =>
	new URL(res.headers.get("location") ?? "", ORIGIN).searchParams.get("error");

beforeAll(async () => {
	await resetTestDatabase();
	await UserModel.init();
	await player("76561198000000786", owner);
	await player("76561198000000787", stranger);
}, 60_000);

// One Discord account per player: every test starts with none linked.
afterEach(async () => {
	await mongoose.connection
		.collection("account")
		.deleteMany({ providerId: "discord" });
});

afterAll(async () => {
	globalThis.fetch = realFetch;
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("Discord link callback in another browser (#786)", () => {
	test("the browser that pressed Connect links as before", async () => {
		const { state, stateCookie } = await startLink();
		const res = await callback(
			"1001",
			state,
			`${owner.cookie}; ${stateCookie}`
		);
		expect(res.status).toBe(302);
		expect(errorOf(res)).toBeNull();
		expect(await discordOwner("1001")).toBe(owner.id);
	});

	test("another browser signed in as the same player finishes the link", async () => {
		const { state } = await startLink();
		const res = await callback("1002", state, owner.cookie);
		expect(res.status).toBe(302);
		expect(errorOf(res)).toBeNull();
		expect(res.headers.get("location")).toContain(PAGE);
		expect(await discordOwner("1002")).toBe(owner.id);
	});

	test("a second Discord account finished elsewhere is refused", async () => {
		const first = await startLink();
		await callback("1011", first.state, owner.cookie);
		expect(await discordOwner("1011")).toBe(owner.id);

		const { state } = await startLink();
		const res = await callback("1012", state, owner.cookie);
		expect(res.status).toBe(302);
		const to = new URL(res.headers.get("location") ?? "", ORIGIN);
		expect(to.pathname).toBe(PAGE);
		expect(errorOf(res)).toBe("link_second_account");
		expect(await discordOwner("1012")).toBeNull();
		expect(await discordOwner("1011")).toBe(owner.id);
	});

	test("a stale state cookie from an earlier try does not block it", async () => {
		const first = await startLink();
		const { state } = await startLink();
		const res = await callback(
			"1003",
			state,
			`${owner.cookie}; ${first.stateCookie}`
		);
		expect(errorOf(res)).toBeNull();
		expect(await discordOwner("1003")).toBe(owner.id);
	});

	test("a browser with no session signs in, then comes back and links", async () => {
		const { state } = await startLink();
		const bare = await callback("1004", state, "");
		expect(bare.status).toBe(302);
		const login = new URL(bare.headers.get("location") ?? "", ORIGIN);
		expect(login.pathname).toBe("/login");
		const back = login.searchParams.get("callbackURL") ?? "";
		expect(back).toBe(
			`/api/auth/callback/discord?code=code-1004&state=${state}`
		);
		expect(await discordOwner("1004")).toBeNull();
		// Steam sign-in accepts it as a place to return to.
		const ctx = await auth.$context;
		expect(ctx.isTrustedOrigin(back, { allowRelativePaths: true })).toBe(true);

		const after = await app.request(`${ORIGIN}${back}`, {
			headers: { cookie: owner.cookie },
			redirect: "manual",
		});
		expect(errorOf(after)).toBeNull();
		expect(await discordOwner("1004")).toBe(owner.id);
	});

	test("another player's browser is turned away and links nothing", async () => {
		const { state } = await startLink();
		const res = await callback("1005", state, stranger.cookie);
		expect(res.status).toBe(302);
		const to = new URL(res.headers.get("location") ?? "", ORIGIN);
		expect(to.pathname).toBe(PAGE);
		expect(errorOf(res)).toBe(OTHER_ACCOUNT_ERROR);
		expect(await discordOwner("1005")).toBeNull();
	});

	test("another browser's state cookie still fails the CSRF check", async () => {
		const mine = await startLink();
		const other = await startLink();
		// The callback for `mine`, in a browser holding another try's cookie
		// and no session: Better Auth's own check answers.
		const res = await callback("1006", mine.state, other.stateCookie);
		expect(res.status).toBe(302);
		expect(errorOf(res)).toBe("state_mismatch");
		expect(await discordOwner("1006")).toBeNull();
	});

	test("the same player's game MOTD session is refused and links nothing", async () => {
		const { state } = await startLink();
		const ctx = await auth.$context;
		const session = await ctx.internalAdapter.createSession(
			owner.id,
			true,
			{
				expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
				scope: "game-motd",
			},
			true
		);
		const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
			.update(session.token)
			.digest("base64");
		const motd = `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
		// The MOTD scope check in app.ts must stay ahead of withLinkResume.
		const res = await callback("1007", state, motd);
		expect(res.status).toBe(403);
		expect(await discordOwner("1007")).toBeNull();
	});

	test("cancelling in another browser says cancelled, signed in or not", async () => {
		const answers = await Promise.all(
			["", owner.cookie, stranger.cookie].map(async (cookie) =>
				cancel((await startLink()).state, cookie)
			)
		);
		for (const res of answers) {
			expect(res.status).toBe(302);
			const to = new URL(res.headers.get("location") ?? "", ORIGIN);
			expect(to.pathname).toBe(PAGE);
			expect(errorOf(res)).toBe("access_denied");
		}
	});

	test("a used or unknown attempt goes to Connections with its reason", async () => {
		const { state } = await startLink();
		const first = await callback("1021", state, owner.cookie);
		expect(errorOf(first)).toBeNull();

		const used = await callback("1021", state, owner.cookie);
		const unknown = await callback("1022", "x".repeat(32), "");
		for (const res of [used, unknown]) {
			expect(res.status).toBe(302);
			const to = new URL(res.headers.get("location") ?? "", ORIGIN);
			expect(to.pathname).toBe("/settings/connections");
			expect(errorOf(res)).toBe("state_mismatch");
		}
		expect(await discordOwner("1021")).toBe(owner.id);
	});
});
