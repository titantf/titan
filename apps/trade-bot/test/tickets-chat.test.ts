// !bug and !ticket in Steam chat: a timeout or a busy backend is tried again
// with the same Idempotency-Key, so the backend opens the ticket once (#804).
// The backend side is in apps/server chat-tickets.test.ts.
import { describe, expect, test } from "bun:test";

import { startTicketsChat, TICKET_RETRY_MS } from "../src/tickets-chat";
import { captureLogger, PARTNER } from "./fixtures";

const OPENED = {
	skipped: [],
	status: "opened",
	ticket: { number: 9, url: "https://hype.example.com/tickets/9" },
};

type Answer = Response | Error;
type Steam = Parameters<typeof startTicketsChat>[0]["steam"];
const UUID = /^[0-9a-f-]{36}$/;

/** The chat with one friend, a backend that answers as told, and the waits. */
function setup(answers: Answer[]) {
	const requests: { headers: Record<string, string>; url: string }[] = [];
	const said: string[] = [];
	const waits: number[] = [];
	let onMessage: ((steamId: string, text: string) => unknown) | null = null;
	startTicketsChat({
		config: {
			BACKEND_URL: "https://api.hype.example.com",
			BOT_API_TOKEN: "t".repeat(40),
			BOT_HMAC_SECRET: "h".repeat(40),
		},
		env: { STEAM_CHAT_TICKETS: "on" },
		fetch: ((url: URL, init: RequestInit) => {
			requests.push({
				headers: init.headers as Record<string, string>,
				url: String(url),
			});
			const next = answers.shift() ?? Response.json(OPENED);
			return next instanceof Error
				? Promise.reject(next)
				: Promise.resolve(next);
		}) as unknown as typeof fetch,
		logger: captureLogger().logger,
		steam: {
			isStopped: () => true,
			onFriendMessage: (
				handler: (steamId: string, text: string) => unknown
			) => {
				onMessage = handler;
			},
			sendFriendMessage: (_steamId: string, text: string) => {
				said.push(text);
				return Promise.resolve(true);
			},
			status: { loggedOn: false },
		} as unknown as Steam,
		wait: (ms) => {
			waits.push(ms);
			return Promise.resolve();
		},
	});
	const write = async (text: string) => {
		await onMessage?.(PARTNER, text);
	};
	return { requests, said, waits, write };
}

const keysOf = (requests: { headers: Record<string, string> }[]) =>
	new Set(requests.map((r) => r.headers["idempotency-key"]));

describe("a ticket from Steam chat", () => {
	test("a timeout and a busy backend are tried again with the same key", async () => {
		const timeout = Object.assign(new Error("timed out"), {
			name: "TimeoutError",
		});
		const { requests, said, waits, write } = setup([
			timeout,
			new Response("busy", { status: 409 }),
		]);
		await write("!bug The map did not load");
		expect(requests).toHaveLength(3);
		expect(requests.every((r) => r.url.endsWith("/chat/tickets"))).toBe(true);
		const keys = keysOf(requests);
		expect(keys.size).toBe(1);
		expect([...keys][0]).toMatch(UUID);
		// Each try is signed again (single-use nonce).
		expect(new Set(requests.map((r) => r.headers["x-bot-nonce"])).size).toBe(3);
		expect(waits).toEqual([...TICKET_RETRY_MS]);
		expect(said).toEqual([expect.stringContaining("#9 is open")]);
	});

	test("after three failed tries the player is told to check, not that nothing was sent", async () => {
		const down = () => new Response("down", { status: 503 });
		const { requests, said, write } = setup([down(), down(), down(), down()]);
		await write("!ticket Where is my item?");
		expect(requests).toHaveLength(3);
		expect(said[0]).toContain("Check your tickets");
		expect(said[0]).not.toContain("nothing was sent");
	});

	test("a banned player is told where to appeal", async () => {
		const { requests, said, write } = setup([
			Response.json({ skipped: [], status: "banned", ticket: null }),
		]);
		await write("!ticket Unban me");
		expect(requests).toHaveLength(1);
		expect(said).toEqual([
			expect.stringContaining("https://api.hype.example.com/banned"),
		]);
	});

	test("commands sent too fast: told once that nothing was sent, then silence", async () => {
		const { requests, said, write } = setup([]);
		await write("!bug");
		await write("!bug The map did not load");
		await write("!bug The map did not load");
		expect(requests).toHaveLength(0);
		expect(said).toEqual([
			expect.stringContaining("Write what went wrong"),
			expect.stringContaining("was not sent"),
		]);
	});

	test("a refusal is not tried again", async () => {
		const { requests, write } = setup([new Response("no", { status: 400 })]);
		await write("!bug x");
		expect(requests).toHaveLength(1);
	});
});
