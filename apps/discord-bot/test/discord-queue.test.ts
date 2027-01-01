import { describe, expect, test } from "bun:test";

import { createDiscordQueue, MAX_QUEUED, routeKey } from "../src/discord-queue";

const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.fake-token.do-not-log";
const CHANNEL = "100000000000000010";

function harness(answers: (() => Response)[]) {
	let now = 0;
	const sleeps: number[] = [];
	const seen: { headers: Record<string, string>; url: string }[] = [];
	const logs: string[] = [];
	const send = createDiscordQueue({
		fetch: (url, init) => {
			seen.push({ headers: init?.headers as Record<string, string>, url });
			const next = answers.shift();
			return next
				? Promise.resolve(next())
				: Promise.reject(new Error("no answer"));
		},
		log: (line) => logs.push(line),
		now: () => now,
		sleep: (ms) => {
			sleeps.push(ms);
			now += ms;
			return Promise.resolve();
		},
		token: TOKEN,
	});
	return { logs, seen, send, sleeps };
}

const json = (
	body: unknown,
	status = 200,
	headers: Record<string, string> = {}
) => new Response(JSON.stringify(body), { headers, status });

describe("routeKey", () => {
	test("keeps the channel or guild id, not the others", () => {
		expect(
			routeKey("PATCH", `/channels/${CHANNEL}/messages/200000000000000001`)
		).toBe(`PATCH /channels/${CHANNEL}/messages/:id`);
		expect(routeKey("GET", `/channels/${CHANNEL}/messages?limit=100`)).toBe(
			`GET /channels/${CHANNEL}/messages`
		);
	});
});

describe("Discord queue", () => {
	test("sends the bot token, JSON and the audit log reason", async () => {
		const h = harness([() => json({ id: "1" })]);
		const answer = await h.send({
			body: { content: "hi" },
			method: "POST",
			path: `/channels/${CHANNEL}/messages`,
			reason: "Honeypot: spam",
		});
		expect(answer).toEqual({ json: { id: "1" }, status: 200 });
		expect(h.seen[0]?.url).toBe(
			`https://discord.com/api/v10/channels/${CHANNEL}/messages`
		);
		expect(h.seen[0]?.headers).toEqual({
			Authorization: `Bot ${TOKEN}`,
			"Content-Type": "application/json",
			"X-Audit-Log-Reason": "Honeypot%3A%20spam",
		});
	});

	test("a 429 waits retry_after and tries again", async () => {
		const h = harness([
			() => json({ global: false, retry_after: 1.5 }, 429),
			() => json({ id: "1" }),
		]);
		const answer = await h.send({ method: "GET", path: "/users/@me" });
		expect(answer.status).toBe(200);
		expect(h.sleeps).toEqual([1500]);
	});

	test("a 429 without JSON waits as long as its header says", async () => {
		const h = harness([
			() =>
				new Response("error code: 1015", {
					headers: { "retry-after": "45" },
					status: 429,
				}),
			() => json({ id: "1" }),
		]);
		const answer = await h.send({ method: "GET", path: "/users/@me" });
		expect(answer.status).toBe(200);
		expect(h.sleeps).toEqual([45_000]);
	});

	test("an empty bucket holds the next call until its reset", async () => {
		const h = harness([
			() =>
				json({ id: "1" }, 200, {
					"x-ratelimit-remaining": "0",
					"x-ratelimit-reset-after": "2",
				}),
			() => json({ id: "2" }),
		]);
		const path = `/channels/${CHANNEL}/messages`;
		const [a, b] = await Promise.all([
			h.send({ body: {}, method: "POST", path }),
			h.send({ body: {}, method: "POST", path }),
		]);
		expect([a.status, b.status]).toEqual([200, 200]);
		expect(h.sleeps).toEqual([2000]);
	});

	test("gives up after three retries and never throws", async () => {
		const limited = () => json({ retry_after: 0.1 }, 429);
		const h = harness([limited, limited, limited, limited]);
		expect((await h.send({ method: "GET", path: "/x" })).status).toBe(429);
		expect((await h.send({ method: "GET", path: "/x" })).status).toBe(0);
		expect(h.logs.join("\n")).not.toContain(TOKEN);
	});

	test("a long line on one route drops the newest calls", async () => {
		const h = harness(
			Array.from({ length: MAX_QUEUED + 5 }, () => () => json({ id: "1" }))
		);
		const path = `/channels/${CHANNEL}/messages`;
		const answers = await Promise.all(
			Array.from({ length: MAX_QUEUED + 5 }, () =>
				h.send({ body: {}, method: "POST", path })
			)
		);
		expect(answers.filter((a) => a.status === 0)).toHaveLength(5);
		expect(h.logs).toHaveLength(1);
	});
});
