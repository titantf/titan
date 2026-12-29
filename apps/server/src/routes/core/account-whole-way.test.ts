// Your data from the first click to the last, over HTTP with a stubbed Steam: a
// player signs in with Steam, downloads their data, deletes the account, the
// job runs when the wait is over, and the player signs in with Steam again.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const {
	AccountDeletionModel,
	ExchangeOrderModel,
	GallerySubmitBanModel,
	mongoose,
	PlayerContractModel,
	TradeBanModel,
	UserModel,
} = await import("@hype/db");
const { runDueDeletions } = await import(
	"../../services/core/account-data/requests"
);
const { tradeBannedAmong } = await import("../../services/core/trade-bans");
const { isSubmitBanned } = await import("../../services/gallery/submissions");

setDefaultTimeout(60_000);

const DAY = 86_400_000;
const STAFF_ONLY = "only-for-staff";
const OPENID = "https://steamcommunity.com/openid";
const SIGNED =
	"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle";

const newId = () => new mongoose.Types.ObjectId();
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_198_670_000_000n + BigInt(seq));
};

const realFetch = globalThis.fetch;
/** Steam says yes to every sign-in and knows no persona. */
const steamSays = (input: string | URL | Request, init?: RequestInit) => {
	const url = input instanceof Request ? input.url : String(input);
	if (url.startsWith(OPENID)) {
		return Promise.resolve(
			new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n")
		);
	}
	if (url.startsWith("https://api.steampowered.com/")) {
		return Promise.resolve(Response.json({ response: { players: [] } }));
	}
	return realFetch(input, init);
};

const cookiesOf = (res: Response) =>
	res.headers
		.getSetCookie()
		.map((line) => line.split(";")[0] ?? "")
		.join("; ");

interface Player {
	cookie: string;
	id: string;
	steamId: string;
}

/** "Sign in through Steam", both ways, as a browser does it. */
async function steamSignIn(steamId: string): Promise<Player> {
	const start = await app.request(
		`${authEnv.origin}/api/auth/steam/sign-in?callbackURL=/`
	);
	expect(start.status).toBe(302);
	const returnTo =
		new URL(start.headers.get("location") ?? "").searchParams.get(
			"openid.return_to"
		) ?? "";
	const callback = new URL(returnTo);
	const claimed = `${OPENID}/id/${steamId}`;
	for (const [key, value] of Object.entries({
		"openid.assoc_handle": "1",
		"openid.claimed_id": claimed,
		"openid.identity": claimed,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": `${OPENID}/login`,
		"openid.response_nonce": `${new Date().toISOString().slice(0, 19)}Z${steamId}`,
		"openid.return_to": returnTo,
		"openid.sig": "s",
		"openid.signed": SIGNED,
	})) {
		callback.searchParams.set(key, value);
	}
	const done = await app.request(callback.toString(), {
		headers: { cookie: cookiesOf(start) },
	});
	expect(done.status).toBe(302);
	expect(done.headers.get("location")).not.toContain("error=");
	const user = await UserModel.findOne({ steamId }, { _id: 1 }).lean();
	expect(user).not.toBeNull();
	return { cookie: cookiesOf(done), id: String(user?._id), steamId };
}

const call = (player: Player, method: string, path: string, body?: unknown) =>
	app.request(`/api/core/account${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			cookie: player.cookie,
			origin: authEnv.origin,
		},
		method,
	});

const isTradeBanned = async (userId: string) =>
	(await tradeBannedAmong([{ userId: oid(userId) }], new Date()))[0];

beforeAll(async () => {
	globalThis.fetch = Object.assign(steamSays, {
		preconnect: realFetch.preconnect,
	});
	await resetTestDatabase();
});

afterAll(async () => {
	globalThis.fetch = realFetch;
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("your data, the whole way", () => {
	test("a downloaded copy has no names of staff or other players", async () => {
		const [player, other] = [
			await steamSignIn(nextSteamId()),
			await steamSignIn(nextSteamId()),
		];
		const now = new Date();
		await ExchangeOrderModel.collection.insertOne({
			createdAt: now,
			steamId: player.steamId,
			tradeLookup: { at: now, byId: newId(), byName: STAFF_ONLY },
			userId: oid(player.id),
		});
		await PlayerContractModel.collection.insertOne({
			authorId: oid(player.id),
			authorSteamId: player.steamId,
			review: {
				reason: "the goal is too high",
				reviewedAt: now,
				reviewerId: oid(other.id),
				reviewerName: STAFF_ONLY,
			},
		});

		const asked = await call(player, "POST", "/export");
		expect(asked.status).toBe(201);
		const { id, url } = (await asked.json()) as { id: string; url: string };
		// The link of one player is nothing to another.
		expect((await call(other, "GET", `/export/${id}`)).status).toBe(404);
		const file = await app.request(url, {
			headers: { cookie: player.cookie, origin: authEnv.origin },
		});
		expect(file.status).toBe(200);
		const text = await file.text();
		expect((JSON.parse(text) as { failed: string[] }).failed).toEqual([]);
		expect(text).toContain("the goal is too high");
		expect(text).toContain("exchange_orders");
		for (const hidden of [STAFF_ONLY, other.id, other.steamId]) {
			expect(text).not.toContain(hidden);
		}
	});

	test("a deleted account that signs in again still has its bans", async () => {
		const steamId = nextSteamId();
		const before = await steamSignIn(steamId);
		const ban = { reason: "scammed a player", steamId };
		await TradeBanModel.create({
			...ban,
			createdAt: new Date(),
			issuedById: newId(),
			userId: oid(before.id),
		});
		await GallerySubmitBanModel.create({
			byId: newId(),
			reason: "not a screenshot",
			userId: oid(before.id),
		});

		const asked = await call(before, "POST", "/deletion", {
			confirm: "DELETE",
		});
		expect(asked.status).toBe(201);
		const { id } = (await asked.json()) as { id: string };
		const alerts: string[] = [];
		const run = (now: Date) =>
			runDueDeletions({
				alert: (kind) => {
					alerts.push(kind);
					return Promise.resolve();
				},
				log: () => undefined,
				now,
				secret: "whole-way-secret",
			});
		// Nothing goes before the wait is over.
		expect(await run(new Date())).toMatchObject({ done: 0 });
		expect(await UserModel.exists({ _id: before.id })).not.toBeNull();
		expect(await run(new Date(Date.now() + 14 * DAY + 60_000))).toMatchObject({
			done: 1,
			failed: 0,
			held: 0,
			retry: 0,
		});
		expect(alerts).toEqual([]);
		expect((await AccountDeletionModel.findById(id).lean())?.status).toBe(
			"done"
		);
		expect(await UserModel.exists({ _id: before.id })).toBeNull();
		expect((await call(before, "GET", "")).status).toBe(401);

		const after = await steamSignIn(steamId);
		expect(after.id).not.toBe(before.id);
		expect((await call(after, "GET", "")).status).toBe(200);
		expect(await isTradeBanned(after.id)).toBe(true);
		expect(await isSubmitBanned(after.id)).toBe(true);
	});
});
