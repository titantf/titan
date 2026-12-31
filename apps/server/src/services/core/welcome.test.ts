// Welcome notification on a player's first sign-in, end to end on MongoDB:
// the app's own Better Auth instance (../../services: createAuth, the Steam
// plugin and its onFirstSignIn wiring) with only Steam faked.
import { afterAll, describe, expect, spyOn, test } from "bun:test";

const STEAM_API = "https://api.steampowered.com/";
const OPENID = "https://steamcommunity.com/openid/login";

// Fake Steam before the auth instance captures `fetch`.
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url.startsWith(OPENID)) {
		return Promise.resolve(
			new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n")
		);
	}
	if (url.startsWith(STEAM_API)) {
		return Promise.resolve(Response.json({ response: { players: [] } }));
	}
	return realFetch(input, init);
}) as typeof fetch;

const { AccountModel, mongoose, NotificationModel, UserModel } = await import(
	"@hype/db"
);
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { clearTestDatabase } = await import("../../testing/db");
const { WELCOME_COPY, WELCOME_TYPE, welcomeNewPlayer } = await import(
	"./welcome"
);

const AUTH = `${ENV.BETTER_AUTH_URL.replace(/\/+$/, "")}/api/auth`;
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const SESSION_COOKIE = "hype.session_token=";

afterAll(async () => {
	globalThis.fetch = realFetch;
	await clearTestDatabase();
	await mongoose.disconnect();
});

let nextSteamId = 76_561_198_500_000_000n;
const newSteamId = () => {
	const id = nextSteamId;
	nextSteamId += 1n;
	return String(id);
};

const cookiesOf = (res: Response) =>
	res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");

/** Start a sign-in: the Steam return URL and the state cookie. */
async function begin(): Promise<{ cookie: string; returnTo: string }> {
	const start = await auth.handler(
		new Request(`${AUTH}/steam/sign-in?callbackURL=%2F`, {
			headers: { origin: ORIGIN },
		})
	);
	const returnTo =
		new URL(start.headers.get("location") ?? "").searchParams.get(
			"openid.return_to"
		) ?? "";
	return { cookie: cookiesOf(start), returnTo };
}

/** Steam's redirect back for `steamId` (check_authentication is faked). */
function callback(
	steamId: string,
	{ cookie, returnTo }: { cookie: string; returnTo: string }
): Promise<Response> {
	const claimed = `https://steamcommunity.com/openid/id/${steamId}`;
	const url = new URL(returnTo);
	for (const [key, value] of Object.entries({
		"openid.assoc_handle": "1",
		"openid.claimed_id": claimed,
		"openid.identity": claimed,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": OPENID,
		"openid.response_nonce": `${new Date().toISOString()}x`,
		"openid.return_to": returnTo,
		"openid.sig": "s",
		"openid.signed":
			"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
	})) {
		url.searchParams.set(key, value);
	}
	return auth.handler(new Request(url.toString(), { headers: { cookie } }));
}

const signIn = async (steamId: string) => callback(steamId, await begin());

const signedIn = (res: Response) =>
	res.status === 302 &&
	res.headers.get("location") === "/" &&
	cookiesOf(res).includes(SESSION_COOKIE);

async function userIdOf(steamId: string): Promise<string> {
	const user = await UserModel.findOne({ steamId }).select("_id").lean();
	return String(user?._id);
}

const welcomesOf = async (steamId: string) =>
	NotificationModel.find({
		recipientId: await userIdOf(steamId),
		type: WELCOME_TYPE,
	}).lean();

describe("welcome notification on first sign-in", () => {
	test("a new player gets one welcome, later sign-ins add none", async () => {
		const steamId = newSteamId();
		expect(signedIn(await signIn(steamId))).toBe(true);
		const [welcome, ...rest] = await welcomesOf(steamId);
		expect(rest).toHaveLength(0);
		expect(welcome?.title).toBe(WELCOME_COPY.title);
		expect(welcome?.message).toBe(WELCOME_COPY.message);
		expect(welcome?.payload).toEqual({ href: WELCOME_COPY.href });
		expect(welcome?.category).toBe("system");
		expect(welcome?.read).toBe(false);
		// In-app only: never handed to the push dispatcher.
		expect(welcome?.push).toBe(false);
		expect(welcome?.senderId).toBeUndefined();

		expect(signedIn(await signIn(steamId))).toBe(true);
		expect(signedIn(await signIn(steamId))).toBe(true);
		expect(await welcomesOf(steamId)).toHaveLength(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: await userIdOf(steamId),
			})
		).toBe(1);
	});

	test("concurrent first callbacks create one user and one welcome", async () => {
		const steamId = newSteamId();
		const starts = await Promise.all([begin(), begin(), begin()]);
		const results = await Promise.all(
			starts.map((start) => callback(steamId, start))
		);
		// The ones that lost the race are signed in to the same account.
		expect(results.map(signedIn)).toEqual([true, true, true]);
		expect(await UserModel.countDocuments({ steamId })).toBe(1);
		expect(
			await AccountModel.countDocuments({
				accountId: steamId,
				providerId: "steam",
			})
		).toBe(1);
		expect(await welcomesOf(steamId)).toHaveLength(1);
	});

	test("an imported legacy player signing in for the first time gets no welcome", async () => {
		const steamId = newSteamId();
		// What packages/migrate writes for a legacy `user` row.
		const user = await UserModel.create({
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: "Old Timer",
			steamId,
		});
		await AccountModel.create({
			accountId: steamId,
			providerId: "steam",
			userId: user.id,
		});
		expect(signedIn(await signIn(steamId))).toBe(true);
		expect(await welcomesOf(steamId)).toHaveLength(0);
	});

	test("a player first seen on a game server is welcomed on their first sign-in", async () => {
		const steamId = newSteamId();
		// services/game/core/players.ts: a user row, no Steam login yet.
		await UserModel.create({
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: "Seen In Game",
			steamId,
		});
		expect(signedIn(await signIn(steamId))).toBe(true);
		expect(signedIn(await signIn(steamId))).toBe(true);
		expect(await welcomesOf(steamId)).toHaveLength(1);
	});

	test("sign-in still succeeds when the welcome insert fails", async () => {
		const steamId = newSteamId();
		const create = spyOn(NotificationModel, "create").mockImplementation((() =>
			Promise.reject(
				new Error("insert failed")
			)) as unknown as typeof NotificationModel.create);
		let res: Response;
		try {
			res = await signIn(steamId);
			expect(create).toHaveBeenCalledTimes(1);
		} finally {
			create.mockRestore();
		}
		expect(signedIn(res)).toBe(true);
		expect(await UserModel.countDocuments({ steamId })).toBe(1);
		expect(await welcomesOf(steamId)).toHaveLength(0);
		// The session the callback set is a working session of the new player.
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: cookiesOf(res) }),
		});
		expect(session?.user.id).toBe(await userIdOf(steamId));
	});

	test("welcomeNewPlayer writes once per player and never throws", async () => {
		const userId = String(new mongoose.Types.ObjectId());
		expect(await welcomeNewPlayer(userId)).toBe("created");
		expect(await welcomeNewPlayer(userId)).toBe("exists");
		expect(
			await NotificationModel.countDocuments({
				recipientId: userId,
				type: WELCOME_TYPE,
			})
		).toBe(1);
		const exists = spyOn(NotificationModel, "exists").mockImplementation(
			(() => {
				throw new Error("db down");
			}) as unknown as typeof NotificationModel.exists
		);
		try {
			expect(await welcomeNewPlayer(userId)).toBe("failed");
		} finally {
			exists.mockRestore();
		}
	});
});
