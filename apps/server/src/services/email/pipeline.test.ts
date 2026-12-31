// Player email pipeline: useSend client (fake fetch), signed tokens, the
// enqueue gates, the outbox sender and the settings/unsubscribe routes.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const { EmailAddressModel, EmailOutboxModel, mongoose, ProfileModel } =
	await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { emailSendConfig } = await import("./config");
const { sendWithUseSend } = await import("./usesend");
const { codeHash, codeMatches, readUnsubscribeToken, unsubscribeToken } =
	await import("./tokens");
const { dispatchAndTell, dispatchEmails, enqueueEmail, MAX_ATTEMPTS } =
	await import("./outbox");
const { alertFailedEmails, EMAIL_FAILED_ALERT, EMAIL_SEND_JOB } = await import(
	"./failed-alert"
);
const { emailSend } = await import("../../jobs/pkg-email");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const SECRET = "test-secret";
const config = {
	apiKey: "us_test_key",
	baseUrl: "https://send.example.test",
	from: "titan <no-reply@example.test>",
	replyTo: null,
};

interface Sent {
	body: Record<string, unknown>;
	headers: Headers;
	url: string;
}

function fakeFetch(responses: (() => Response)[]) {
	const sent: Sent[] = [];
	const impl = ((url: string | URL, init?: RequestInit) => {
		sent.push({
			body: JSON.parse(String(init?.body)),
			headers: new Headers(init?.headers),
			url: String(url),
		});
		const next = responses.shift() ?? (() => Response.json({ emailId: "x" }));
		return Promise.resolve(next());
	}) as typeof fetch;
	return { impl, sent };
}

let seq = 0;
async function makeUser(contactEmail = "") {
	seq += 1;
	const steamId = String(76_561_198_400_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `mail-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		contactEmail,
		name: `mail-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
	};
}

const verify = (userId: string, address: string, optOut: string[] = []) =>
	EmailAddressModel.create({ address, optOut, userId, verifiedAt: new Date() });

const input = (userId: string, key = `receipt:${userId}:${seq}`) => ({
	data: {},
	idempotencyKey: key,
	kind: "gift-received" as const,
	userId,
});

beforeEach(async () => {
	await Promise.all([
		EmailOutboxModel.deleteMany({}),
		EmailAddressModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await mongoose.disconnect();
});

describe("useSend client", () => {
	test("posts bearer auth, idempotency key and headers", async () => {
		const { impl, sent } = fakeFetch([
			() => Response.json({ emailId: "em_1" }),
		]);
		const result = await sendWithUseSend(
			config,
			{
				headers: { "List-Unsubscribe": "<https://x/u>" },
				html: "<p>hi</p>",
				idempotencyKey: "k1",
				subject: "Hi",
				text: "hi",
				to: "a@example.test",
			},
			{ fetchImpl: impl }
		);
		expect(result).toEqual({ ok: true, providerId: "em_1" });
		expect(sent[0]?.url).toBe("https://send.example.test/api/v1/emails");
		expect(sent[0]?.headers.get("authorization")).toBe("Bearer us_test_key");
		expect(sent[0]?.headers.get("idempotency-key")).toBe("k1");
		expect(sent[0]?.body.to).toBe("a@example.test");
		expect(sent[0]?.body.headers).toEqual({
			"List-Unsubscribe": "<https://x/u>",
		});
	});

	test("5xx and 429 retry, 4xx does not", async () => {
		const mail = {
			html: "h",
			idempotencyKey: "k",
			subject: "s",
			text: "t",
			to: "a@example.test",
		};
		for (const [status, retry] of [
			[500, true],
			[429, true],
			[400, false],
			[403, false],
		] as const) {
			const { impl } = fakeFetch([() => new Response("no", { status })]);
			// biome-ignore lint/performance/noAwaitInLoops: a few cases
			const result = await sendWithUseSend(config, mail, { fetchImpl: impl });
			expect(result.ok).toBe(false);
			expect(!result.ok && result.retry).toBe(retry);
		}
	});

	test("config needs url, key and sender", () => {
		expect(emailSendConfig({})).toBeNull();
		expect(
			emailSendConfig({
				EMAIL_FROM: "a@b.c",
				USESEND_API_KEY: "k",
				USESEND_URL: "https://s/",
			})?.baseUrl
		).toBe("https://s");
	});
});

describe("tokens", () => {
	test("unsubscribe token round trip and tamper check", () => {
		const id = "0123456789abcdef01234567";
		const token = unsubscribeToken(SECRET, id, "recap");
		expect(readUnsubscribeToken(SECRET, token)).toEqual({
			category: "recap",
			userId: id,
		});
		expect(readUnsubscribeToken("other", token)).toBeNull();
		expect(
			readUnsubscribeToken(SECRET, token.replace("recap", "news"))
		).toBeNull();
	});

	test("code hash matches only the same code and address", () => {
		const id = "0123456789abcdef01234567";
		const stored = codeHash(SECRET, id, "a@b.c", "123456");
		expect(codeMatches(stored, codeHash(SECRET, id, "a@b.c", "123456"))).toBe(
			true
		);
		expect(codeMatches(stored, codeHash(SECRET, id, "a@b.c", "123457"))).toBe(
			false
		);
		expect(codeMatches(stored, codeHash(SECRET, id, "x@b.c", "123456"))).toBe(
			false
		);
	});
});

describe("enqueue", () => {
	test("gates: disabled, no address, unverified, opted out", async () => {
		const none = await makeUser();
		expect(await enqueueEmail(input(none.id), { config: null })).toEqual({
			reason: "disabled",
			status: "skipped",
		});
		expect(await enqueueEmail(input(none.id), { config })).toEqual({
			reason: "no-address",
			status: "skipped",
		});
		const pending = await makeUser("p@example.test");
		expect(await enqueueEmail(input(pending.id), { config })).toEqual({
			reason: "unverified",
			status: "skipped",
		});
		const changed = await makeUser("new@example.test");
		await verify(changed.id, "old@example.test");
		expect((await enqueueEmail(input(changed.id), { config })).status).toBe(
			"skipped"
		);
		const off = await makeUser("off@example.test");
		await verify(off.id, "off@example.test", ["account"]);
		expect(await enqueueEmail(input(off.id), { config })).toEqual({
			reason: "opted-out",
			status: "skipped",
		});
		// Required mail ignores the opt-out.
		const receipt = await enqueueEmail(
			{ ...input(off.id), kind: "receipt" },
			{ config }
		);
		expect(receipt.status).toBe("queued");
	});

	test("one row per idempotency key", async () => {
		const user = await makeUser("Mixed@Example.test");
		await verify(user.id, "mixed@example.test");
		expect((await enqueueEmail(input(user.id, "k-1"), { config })).status).toBe(
			"queued"
		);
		expect((await enqueueEmail(input(user.id, "k-1"), { config })).status).toBe(
			"duplicate"
		);
		const row = await EmailOutboxModel.findOne({
			idempotencyKey: "k-1",
		}).lean();
		expect(row?.to).toBe("mixed@example.test");
	});
});

describe("dispatch", () => {
	const giftData = { fromName: "A", items: ["Key"] };

	test("sends, adds one-click unsubscribe for optional mail", async () => {
		const user = await makeUser("s@example.test");
		await verify(user.id, "s@example.test");
		await enqueueEmail(
			{ ...input(user.id, "g-1"), data: giftData },
			{ config }
		);
		const { impl, sent } = fakeFetch([
			() => Response.json({ emailId: "em_9" }),
		]);
		const stats = await dispatchEmails({ config, fetchImpl: impl });
		expect(stats).toEqual({ failed: 0, retried: 0, sent: 1 });
		const headers = sent[0]?.body.headers as Record<string, string>;
		expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
		expect(headers["List-Unsubscribe"]).toContain(
			"/api/core/email/unsubscribe?t="
		);
		const row = await EmailOutboxModel.findOne({
			idempotencyKey: "g-1",
		}).lean();
		expect(row?.status).toBe("sent");
		expect(row?.providerId).toBe("em_9");
	});

	test("retries a 5xx with backoff, fails bad data at once", async () => {
		const user = await makeUser("r@example.test");
		await verify(user.id, "r@example.test");
		await enqueueEmail(
			{ ...input(user.id, "r-1"), data: giftData },
			{ config }
		);
		const { impl } = fakeFetch([() => new Response("down", { status: 503 })]);
		expect(await dispatchEmails({ config, fetchImpl: impl })).toEqual({
			failed: 0,
			retried: 1,
			sent: 0,
		});
		const row = await EmailOutboxModel.findOne({
			idempotencyKey: "r-1",
		}).lean();
		expect(row?.status).toBe("queued");
		expect(row?.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
		// Not due yet: nothing claimed.
		expect((await dispatchEmails({ config, fetchImpl: impl })).retried).toBe(0);

		await enqueueEmail(
			{ ...input(user.id, "bad-1"), data: { nope: 1 } },
			{ config }
		);
		const bad = await dispatchEmails({ config, fetchImpl: fakeFetch([]).impl });
		expect(bad.failed).toBe(1);
		expect(
			(await EmailOutboxModel.findOne({ idempotencyKey: "bad-1" }).lean())
				?.status
		).toBe("failed");
	});

	test("account-deleted goes to the given address and leaves no row", async () => {
		const queued = await enqueueEmail(
			{
				data: { deletedAt: "2026-12-25T03:00:00.000Z" },
				idempotencyKey: "account-deleted:d-1",
				kind: "account-deleted",
				to: "Gone@Example.test",
				userId: new mongoose.Types.ObjectId().toString(),
			},
			{ config }
		);
		expect(queued.status).toBe("queued");
		const { impl, sent } = fakeFetch([
			() => Response.json({ emailId: "em_d" }),
		]);
		expect((await dispatchEmails({ config, fetchImpl: impl })).sent).toBe(1);
		expect(sent[0]?.body.to).toBe("gone@example.test");
		expect(
			await EmailOutboxModel.countDocuments({ kind: "account-deleted" })
		).toBe(0);
	});

	test("a mail that waited follows the switches and the address of now", async () => {
		const waiting = async (address: string, key: string) => {
			const user = await makeUser(address);
			await verify(user.id, address);
			await enqueueEmail(
				{ ...input(user.id, key), data: giftData },
				{ config }
			);
			const { impl } = fakeFetch([() => new Response("down", { status: 503 })]);
			const first = await dispatchEmails({ config, fetchImpl: impl });
			expect(first.retried).toBe(1);
			return user;
		};
		const off = await waiting("off2@example.test", "l-1");
		const gone = await waiting("gone2@example.test", "l-2");
		const moved = await waiting("old2@example.test", "l-3");
		await EmailAddressModel.updateOne(
			{ userId: off.id },
			{ $addToSet: { optOut: "account" } }
		);
		const contact = (userId: string, contactEmail: string) =>
			ProfileModel.updateOne({ userId }, { $set: { contactEmail } });
		await contact(gone.id, "");
		await contact(moved.id, "new2@example.test");
		await EmailAddressModel.updateOne(
			{ userId: moved.id },
			{ $set: { address: "new2@example.test" } }
		);
		await EmailOutboxModel.updateMany(
			{},
			{ $set: { nextAttemptAt: new Date(0) } }
		);
		const { impl, sent } = fakeFetch([]);
		expect(await dispatchEmails({ config, fetchImpl: impl })).toEqual({
			failed: 0,
			retried: 0,
			sent: 1,
		});
		expect(sent.map((s) => s.body.to)).toEqual(["new2@example.test"]);
		expect(await EmailOutboxModel.distinct("idempotencyKey")).toEqual(["l-3"]);
	});

	test("gives up after the last attempt", async () => {
		const user = await makeUser("g@example.test");
		await verify(user.id, "g@example.test");
		await enqueueEmail(
			{ ...input(user.id, "x-1"), data: giftData },
			{ config }
		);
		await EmailOutboxModel.updateOne(
			{ idempotencyKey: "x-1" },
			{ $set: { attempts: MAX_ATTEMPTS - 1 } }
		);
		const { impl } = fakeFetch([() => new Response("down", { status: 500 })]);
		expect((await dispatchEmails({ config, fetchImpl: impl })).failed).toBe(1);
	});

	test("staff hear of an email refused on its first try, right after it was queued", async () => {
		const user = await makeUser("w@example.test");
		await verify(user.id, "w@example.test");
		const alerts: { job: string; kind: string; staff: string }[] = [];
		const tell = (failed: number) =>
			alertFailedEmails(failed, (alert) => {
				alerts.push(alert);
				return Promise.resolve(true);
			});
		const send = async (key: string, status: number) => {
			await enqueueEmail(
				{ ...input(user.id, key), data: giftData },
				{ config }
			);
			const { impl } = fakeFetch([() => new Response("{}", { status })]);
			return await dispatchAndTell({ config, fetchImpl: impl }, tell);
		};
		// Tried again later: nothing to tell yet.
		expect((await send("w-1", 503)).retried).toBe(1);
		expect(alerts).toEqual([]);
		expect((await send("w-2", 401)).failed).toBe(1);
		expect(alerts).toMatchObject([
			{ job: emailSend.name, kind: EMAIL_FAILED_ALERT },
		]);
		expect(emailSend.name).toBe(EMAIL_SEND_JOB);
		expect(alerts[0]?.staff).toContain("Failed in this run: 1.");
	});
});

describe("routes", () => {
	const call = (
		method: string,
		path: string,
		cookie: string | null,
		body?: unknown
	) =>
		app.request(path, {
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			headers: {
				"content-type": "application/json",
				origin: ORIGIN,
				...(cookie ? { cookie } : {}),
			},
			method,
		});

	test("send code, wrong code, right code, categories", async () => {
		const user = await makeUser("v@example.test");
		let res = await call("GET", "/api/core/settings/email", user.cookie);
		expect(await res.json()).toMatchObject({
			address: "v@example.test",
			codePending: false,
			sendingEnabled: true,
			verified: false,
		});
		res = await call(
			"POST",
			"/api/core/settings/email/verify/send",
			user.cookie
		);
		expect(res.status).toBe(200);
		const row = await EmailOutboxModel.findOne({
			kind: "verify-address",
		}).lean();
		expect(row?.to).toBe("v@example.test");
		const code = String((row?.data as { code?: string } | undefined)?.code);
		res = await call("POST", "/api/core/settings/email/verify", user.cookie, {
			code: code === "000000" ? "000001" : "000000",
		});
		expect(res.status).toBe(400);
		res = await call("POST", "/api/core/settings/email/verify", user.cookie, {
			code,
		});
		expect(await res.json()).toMatchObject({ verified: true });
		res = await call(
			"PATCH",
			"/api/core/settings/email/categories",
			user.cookie,
			{
				news: false,
			}
		);
		expect(await res.json()).toMatchObject({
			categories: { account: true, news: false, recap: true },
		});
	});

	test("one-click unsubscribe needs no origin or cookie", async () => {
		const user = await makeUser("u@example.test");
		await verify(user.id, "u@example.test");
		const t = unsubscribeToken(ENV.BETTER_AUTH_SECRET, user.id, "recap");
		const res = await app.request(
			`/api/core/email/unsubscribe?t=${encodeURIComponent(t)}`,
			{
				body: "List-Unsubscribe=One-Click",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				method: "POST",
			}
		);
		expect(res.status).toBe(200);
		const state = await EmailAddressModel.findOne({ userId: user.id }).lean();
		expect(state?.optOut).toEqual(["recap"]);
		const bad = await app.request("/api/core/email/unsubscribe?t=nope", {
			method: "POST",
		});
		expect(bad.status).toBe(400);
	});
});
