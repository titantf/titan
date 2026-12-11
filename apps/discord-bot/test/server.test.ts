// Signature gate and HTTP surface of the bot.
import { describe, expect, test } from "bun:test";

import { createCommands } from "../src/commands";
import {
	createReplayGuard,
	REPLAY_MAX_IDS,
	REPLAY_TTL_MS,
} from "../src/replay";
import type { LogFields } from "../src/server";
import { createHandler, MAX_BODY_BYTES } from "../src/server";
import { MAX_SKEW_SECONDS, verifyDiscordSignature } from "../src/verify";
import { command, fakeBackend, ID, keyPair, ping } from "./fixtures";

const keys = await keyPair();
const other = await keyPair();
const now = () => Math.floor(Date.now() / 1000);

function setup(clock?: () => number) {
	const fake = fakeBackend();
	const logs: { fields?: LogFields; level: string; msg: string }[] = [];
	const handler = createHandler({
		handle: createCommands({
			backend: fake.backend,
			color: 0,
			siteName: "Hype",
			siteUrl: "https://hype.example.com",
		}),
		log: (level, msg, fields) => logs.push({ fields, level, msg }),
		...(clock ? { now: clock } : {}),
		publicKeyHex: keys.publicHex,
	});
	const post = async (
		payload: unknown,
		opts: {
			path?: string;
			sign?: typeof keys.sign;
			ts?: number;
			headers?: Record<string, string>;
		} = {}
	) => {
		const body =
			typeof payload === "string" ? payload : JSON.stringify(payload);
		const ts = opts.ts ?? now();
		const res = await handler(
			new Request(`http://bot.local${opts.path ?? "/interactions"}`, {
				body,
				headers: {
					"content-type": "application/json",
					"x-signature-ed25519": await (opts.sign ?? keys.sign)(body, ts),
					"x-signature-timestamp": String(ts),
					...opts.headers,
				},
				method: "POST",
			})
		);
		// biome-ignore lint/suspicious/noExplicitAny: the test reads loose fields of a JSON reply; typing them adds nothing
		return { body: (await res.json()) as any, status: res.status };
	};
	return { ...fake, handler, logs, post };
}

describe("verifyDiscordSignature", () => {
	test("a valid signature verifies; tampered body, wrong key and stale time do not", async () => {
		const body = '{"type":1}';
		const ts = now();
		const base = {
			body,
			publicKeyHex: keys.publicHex,
			signatureHex: await keys.sign(body, ts),
			timestamp: String(ts),
		};
		expect(await verifyDiscordSignature(base)).toBe(true);
		expect(await verifyDiscordSignature({ ...base, body: '{"type":2}' })).toBe(
			false
		);
		expect(
			await verifyDiscordSignature({
				...base,
				signatureHex: await other.sign(body, ts),
			})
		).toBe(false);
		expect(
			await verifyDiscordSignature({
				...base,
				nowSeconds: ts + MAX_SKEW_SECONDS + 1,
			})
		).toBe(false);
		expect(
			await verifyDiscordSignature({
				...base,
				nowSeconds: ts - MAX_SKEW_SECONDS - 1,
			})
		).toBe(false);
		expect(await verifyDiscordSignature({ ...base, signatureHex: "zz" })).toBe(
			false
		);
		expect(await verifyDiscordSignature({ ...base, signatureHex: null })).toBe(
			false
		);
		expect(await verifyDiscordSignature({ ...base, timestamp: null })).toBe(
			false
		);
		expect(await verifyDiscordSignature({ ...base, timestamp: "1e9" })).toBe(
			false
		);
		expect(
			await verifyDiscordSignature({ ...base, publicKeyHex: "abcd" })
		).toBe(false);
	});
});

describe("POST /interactions", () => {
	test("PING with a valid signature gets PONG, on both paths", async () => {
		const { post } = setup();
		const res = await post(ping());
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ type: 1 });
		expect(
			(await post(ping(), { path: "/discord/interactions" })).body
		).toEqual({ type: 1 });
	});

	test("missing, foreign or stale signatures get 401 and reach no command", async () => {
		const { handler, post, calls } = setup();
		const noSig = await handler(
			new Request("http://bot.local/interactions", {
				body: JSON.stringify(command("unlink", ID.alpha)),
				headers: { "content-type": "application/json" },
				method: "POST",
			})
		);
		expect(noSig.status).toBe(401);
		expect(
			(await post(command("unlink", ID.alpha), { sign: other.sign })).status
		).toBe(401);
		expect(
			(await post(command("unlink", ID.alpha), { ts: now() - 3600 })).status
		).toBe(401);
		expect(calls).toHaveLength(0);
	});

	test("a signed body that is not an interaction is a 400", async () => {
		const { post } = setup();
		expect((await post({ hello: "world" })).status).toBe(400);
		expect((await post("not json")).status).toBe(400);
		// Discord gives every interaction an id; one without is not from Discord.
		expect((await post({ type: 1 })).status).toBe(400);
	});

	test("an oversized body is refused before anything else", async () => {
		const { post } = setup();
		const res = await post({ ...ping(), pad: "x".repeat(MAX_BODY_BYTES) });
		expect(res.status).toBe(413);
	});

	test("a signed command is answered and logged without the user's id or input", async () => {
		const { post, logs } = setup();
		const res = await post(
			command("rank", ID.alpha, [{ name: "player", type: 3, value: "Alpha" }])
		);
		expect(res.status).toBe(200);
		expect(res.body.data.embeds[0].title).toBe("Alpha");
		const line = JSON.stringify(logs);
		expect(line).toContain('"command":"rank"');
		expect(line).not.toContain(ID.alpha);
		expect(line).not.toContain("Alpha");
	});
});

describe("replayed interactions", () => {
	test("the same signed request is answered once; a replay gets 409 and changes nothing", async () => {
		let at = Date.now();
		const { post, calls, shared, logs } = setup(() => at);
		const ts = Math.floor(at / 1000);
		const on = command("sharing", ID.alpha, [
			{ name: "state", type: 3, value: "on" },
		]);
		const first = await post(on, { ts });
		expect(first.status).toBe(200);
		expect(first.body.data.content).toContain("Sharing is on");

		// The owner turns sharing off again, with a new interaction.
		const off = command("sharing", ID.alpha, [
			{ name: "state", type: 3, value: "off" },
		]);
		expect((await post(off, { ts })).status).toBe(200);
		expect(shared.has(ID.alpha)).toBe(false);

		// Someone who captured the first request sends it again, signature and all.
		at += 60_000;
		const replay = await post(on, { ts });
		expect(replay.status).toBe(409);
		expect(replay.body).toEqual({ error: { code: "REPLAYED_INTERACTION" } });
		expect(shared.has(ID.alpha)).toBe(false);
		expect(calls.filter((c) => c.startsWith("setSharing"))).toEqual([
			`setSharing:${ID.alpha}:true`,
			`setSharing:${ID.alpha}:false`,
		]);
		const line = JSON.stringify(logs);
		expect(line).toContain("replayed interaction refused");
		expect(line).not.toContain(ID.alpha);

		// Once the guard forgets the id, the signature is too old to verify.
		at += REPLAY_TTL_MS;
		expect((await post(on, { ts })).status).toBe(401);
		expect(shared.has(ID.alpha)).toBe(false);
	});

	test("the guard outlives every timestamp the signature check accepts", async () => {
		// Accepted at the start of a second, signed as far in the future as the
		// check allows: the request that stays valid the longest.
		const at = Math.floor(Date.now() / 1000) * 1000;
		const ts = at / 1000 + MAX_SKEW_SECONDS;
		let clock = at;
		const { post, calls } = setup(() => clock);
		const unlink = command("unlink", ID.bravo);
		expect((await post(unlink, { ts })).status).toBe(200);
		// The last millisecond the signature still verifies.
		clock = (ts + MAX_SKEW_SECONDS) * 1000 + 999;
		expect((await post(unlink, { ts })).status).toBe(409);
		clock += 1;
		expect((await post(unlink, { ts })).status).toBe(401);
		expect(calls).toEqual([`unlink:${ID.bravo}`]);
		expect(REPLAY_TTL_MS).toBe((2 * MAX_SKEW_SECONDS + 1) * 1000);
	});

	test("createReplayGuard: one use per id, forgotten after the ttl, bounded in size", () => {
		let clock = 1000;
		const guard = createReplayGuard({
			maxIds: 3,
			now: () => clock,
			ttlMs: 100,
		});
		expect(guard.firstUse("a")).toBe(true);
		expect(guard.firstUse("a")).toBe(false);
		clock += 100;
		expect(guard.firstUse("a")).toBe(false);
		clock += 1;
		expect(guard.firstUse("a")).toBe(true);

		expect(guard.firstUse("b")).toBe(true);
		expect(guard.firstUse("c")).toBe(true);
		expect(guard.size()).toBe(3);
		// Full: the oldest id makes room, the newer ones stay refused.
		expect(guard.firstUse("d")).toBe(true);
		expect(guard.size()).toBe(3);
		expect(guard.firstUse("b")).toBe(false);
		expect(guard.firstUse("c")).toBe(false);
		expect(guard.firstUse("d")).toBe(false);

		clock += 101;
		expect(guard.firstUse("e")).toBe(true);
		expect(guard.size()).toBe(1);
		expect(REPLAY_MAX_IDS).toBeGreaterThanOrEqual(10_000);
	});
});

describe("other routes", () => {
	test("health answers, everything else is 404 or 405", async () => {
		const { handler } = setup();
		const get = (path: string, method = "GET") =>
			handler(new Request(`http://bot.local${path}`, { method }));
		expect((await get("/healthz")).status).toBe(200);
		expect((await get("/livez")).status).toBe(200);
		expect((await get("/interactions")).status).toBe(405);
		expect((await get("/")).status).toBe(404);
		expect((await get("/api/discord/bot/players", "POST")).status).toBe(404);
	});
});
