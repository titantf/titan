// bun test packages/auth/src/plugins/steam-repeat-sign-in.test.ts
// Signing in with Steam again in the same browser (#5813): the session it held
// before ends, but only the same player's own, and never at the cost of the
// sign-in.
import { describe, expect, spyOn, test } from "bun:test";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { STEAM_OPENID_ENDPOINT, steam } from "./steam";
import type { MoveSession, SessionMove } from "./steam-session";

const BASE = "http://localhost:3000";
const ANN = "76561198000000001";
const BOB = "76561198000000002";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0";

const fakeSteam = (async () =>
	new Response(
		"ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
	)) as unknown as typeof fetch;

interface Row {
	[key: string]: unknown;
}

function createHarness(moveSession?: MoveSession) {
	const db: Record<"account" | "session" | "user" | "verification", Row[]> = {
		account: [],
		session: [],
		user: [],
		verification: [],
	};
	const auth = betterAuth({
		baseURL: BASE,
		database: memoryAdapter(db),
		logger: { disabled: true },
		plugins: [steam({ fetch: fakeSteam, moveSession })],
		secret: "test-secret-test-secret-test-secret",
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
	return { auth, db };
}

type Harness = ReturnType<typeof createHarness>;

const pairsOf = (res: Response) =>
	res.headers.getSetCookie().map((line) => line.split(";")[0] ?? "");

/** The session cookie a sign-in left in the browser. */
const heldBy = (res: Response) =>
	pairsOf(res).find((pair) => pair.includes("session_token=")) ?? "";

/** Signs `steamId` in on the website; `cookie`: what the browser held. */
async function signIn(
	{ auth }: Harness,
	steamId: string,
	{ cookie = "", userAgent = BROWSER } = {}
): Promise<Response> {
	const start = await auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?callbackURL=%2Fafter`)
	);
	const steamUrl = new URL(start.headers.get("location") ?? "");
	const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
	const claimed = `https://steamcommunity.com/openid/id/${steamId}`;
	const callback = new URL(returnTo);
	for (const [key, value] of Object.entries({
		"openid.assoc_handle": "1",
		"openid.claimed_id": claimed,
		"openid.identity": claimed,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": STEAM_OPENID_ENDPOINT,
		"openid.response_nonce": "n",
		"openid.return_to": returnTo,
		"openid.sig": "s",
		"openid.signed":
			"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
	})) {
		callback.searchParams.set(key, value);
	}
	const res = await auth.handler(
		new Request(callback.toString(), {
			headers: {
				cookie: [...pairsOf(start), cookie].filter(Boolean).join("; "),
				"user-agent": userAgent,
			},
		})
	);
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe("/after");
	expect(heldBy(res)).not.toBe("");
	return res;
}

const idsOf = ({ db }: Harness) => db.session.map((row) => String(row.id));

describe("signing in again in the same browser", () => {
	test("leaves one session, moved before the old one ends", async () => {
		const moves: (SessionMove & { sessions: number })[] = [];
		const harness: Harness = createHarness((move) => {
			moves.push({ ...move, sessions: harness.db.session.length });
			return Promise.resolve();
		});
		const first = await signIn(harness, ANN);
		const [from] = idsOf(harness);
		const again = await signIn(harness, ANN, { cookie: heldBy(first) });
		expect(harness.db.session).toHaveLength(1);
		const [to] = idsOf(harness);
		expect(to).not.toBe(from as string);
		expect(moves).toEqual([
			{
				from: from as string,
				sessions: 2,
				to: to as string,
				userId: String(harness.db.user[0]?.id),
			},
		]);
		const now = await harness.auth.api.getSession({
			headers: new Headers({ cookie: heldBy(again) }),
		});
		expect(now?.session.id).toBe(to as string);
	});

	test("another browser of the player stays signed in", async () => {
		const harness = createHarness();
		await signIn(harness, ANN);
		await signIn(harness, ANN);
		expect(harness.db.session).toHaveLength(2);
	});

	test("another player's session is left alone", async () => {
		let moved = 0;
		const harness = createHarness(() => {
			moved += 1;
			return Promise.resolve();
		});
		const ann = await signIn(harness, ANN);
		await signIn(harness, BOB, { cookie: heldBy(ann) });
		expect(harness.db.session).toHaveLength(2);
		expect(moved).toBe(0);
	});

	test("a cookie with a wrong signature ends nothing", async () => {
		const harness = createHarness();
		const first = heldBy(await signIn(harness, ANN));
		const [name, value = ""] = first.split("=");
		const [token] = decodeURIComponent(value).split(".");
		const forged = `${name}=${encodeURIComponent(`${token}.${btoa("x".repeat(32))}`)}`;
		await signIn(harness, ANN, { cookie: forged });
		expect(harness.db.session).toHaveLength(2);
	});

	test("the session Titan Launcher lends its pages stays", async () => {
		const harness = createHarness();
		const launcher = await signIn(harness, ANN, {
			userAgent: "TitanDesktop/1.0.0",
		});
		await signIn(harness, ANN, { cookie: heldBy(launcher) });
		expect(harness.db.session).toHaveLength(2);
	});
});

describe("the sign-in stands", () => {
	test("when the move fails: the old session stays too", async () => {
		const harness = createHarness(() => Promise.reject(new Error("no")));
		const first = await signIn(harness, ANN);
		await signIn(harness, ANN, { cookie: heldBy(first) });
		expect(harness.db.session).toHaveLength(2);
	});

	test("when the old session cannot be deleted", async () => {
		const harness = createHarness();
		const first = await signIn(harness, ANN);
		const { internalAdapter } = await harness.auth.$context;
		const remove = spyOn(internalAdapter, "deleteSession").mockRejectedValue(
			new Error("no")
		);
		await signIn(harness, ANN, { cookie: heldBy(first) });
		expect(remove).toHaveBeenCalledTimes(1);
		expect(harness.db.session).toHaveLength(2);
	});
});
