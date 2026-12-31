// Tickets from the Discord bot and the Steam bot's chat, through the real app
// and a test database: who may open one, which files are kept, what staff and
// the owner see, and the staff replies on their way back.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { mintSessionCookie } from "../../testing/session-users";
import { DISCORD_USER_HEADER } from "../discord-bot/schemas";
import {
	BASE,
	bootBotApi,
	ID,
	sha256,
	TOKEN,
	TOKEN_HASHES,
} from "../discord-bot/test-helpers";
import { canonicalRequest, signCanonical } from "../tradebot/signing";

setDefaultTimeout(60_000);

const CHAT_TOKEN = "steam-chat-token-for-tests-0123456789abcdef";
const CHAT_HMAC = "steam-chat-hmac-for-tests-0123456789abcdef";
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;
process.env.TRADEBOT_ENABLED = "true";
process.env.TRADEBOT_BOT_STEAMID = "76561198000000001";
process.env.TRADEBOT_TRADE_URL =
	"https://steamcommunity.com/tradeoffer/new/?partner=1&token=test";
process.env.TRADEBOT_API_TOKEN_SHA256 = sha256(CHAT_TOKEN);
process.env.TRADEBOT_HMAC_SECRET = CHAT_HMAC;

const { call, steamIds, userIds } = await bootBotApi();
const {
	BugReportModel,
	RateLimitModel,
	SUPPORT_RELAY_MAX_ATTEMPTS,
	SupportRelayModel,
	SupportTicketModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { closeTicket, getTicketThread, replyToTicket } = await import(
	"./tickets"
);
const { claimRelays, RELAY_CLAIM_MS } = await import("./relays");
const { sweepTicketFiles } = await import("./ticket-attachments");

const app = createApp();
/** Tickets and bug reports opened so far: each kind has its own records. */
const openedCount = async () =>
	(await SupportTicketModel.countDocuments()) +
	(await BugReportModel.countDocuments());
const staff = {
	name: "Mod",
	role: "mod",
	steamId: null,
	userId: "6566c0de0000000000000001",
};

interface Answer {
	error?: { code?: string };
	recorded?: boolean;
	relays?: { id: string; target: string; text: string; ticket: number }[];
	skipped?: { name: string; reason: string }[];
	status?: string;
	ticket?: { number: number; url: string } | null;
}

/* ------------------------------ Discord's CDN ----------------------------- */

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	"base64"
);
const CDN = "https://cdn.discordapp.com/ephemeral-attachments/1/2";
const realFetch = globalThis.fetch;
const fetched: string[] = [];
globalThis.fetch = Object.assign(
	(input: Request | URL | string, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		if (!url.startsWith(CDN)) {
			return realFetch(input, init);
		}
		fetched.push(url);
		if (url.endsWith("gone.png")) {
			return Promise.resolve(new Response("gone", { status: 404 }));
		}
		return Promise.resolve(
			new Response(url.endsWith(".png") ? PNG : "MZ\u0000\u0000")
		);
	},
	{ preconnect: realFetch.preconnect }
);
afterAll(() => {
	globalThis.fetch = realFetch;
});

const file = (name: string, size = PNG.length) => ({
	name,
	size,
	url: `${CDN}/${name}`,
});

/* --------------------------------- callers -------------------------------- */

async function fromDiscord(discordId: string | undefined, body: unknown) {
	const res = await call("/tickets", { body, discordId, method: "POST" });
	return { body: res.body as unknown as Answer, status: res.status };
}

/** The Discord bot's ticket call with its Idempotency-Key, as it retries it. */
async function fromDiscordKeyed(discordId: string, body: unknown, key: string) {
	const res = await app.request(`${BASE}/tickets`, {
		body: JSON.stringify(body),
		headers: {
			authorization: `Bearer ${TOKEN}`,
			"content-type": "application/json",
			"idempotency-key": key,
			[DISCORD_USER_HEADER]: discordId,
		},
		method: "POST",
	});
	return { body: (await res.json()) as Answer, status: res.status };
}

async function fromSteam(
	path: string,
	body: unknown = {},
	token = CHAT_TOKEN,
	key?: string
) {
	const raw = JSON.stringify(body);
	const full = `/api/tradebot/chat${path}`;
	const timestamp = String(Date.now());
	const nonce = randomBytes(16).toString("hex");
	const res = await app.request(full, {
		body: raw,
		headers: {
			...(key ? { "idempotency-key": key } : {}),
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			"x-bot-nonce": nonce,
			"x-bot-signature": signCanonical(
				CHAT_HMAC,
				canonicalRequest({
					body: raw,
					method: "POST",
					nonce,
					path: full,
					timestamp,
				})
			),
			"x-bot-timestamp": timestamp,
		},
		method: "POST",
	});
	return { body: (await res.json()) as Answer, status: res.status };
}

async function relay(path: string, body: unknown = {}) {
	const res = await call(`/relays${path}`, { body, method: "POST" });
	return { body: res.body as unknown as Answer, status: res.status };
}

const numberOf = (answer: Answer): number => {
	expect(answer.status).toBe("opened");
	return answer.ticket?.number ?? 0;
};

async function download(url: string, userId?: string) {
	return await app.request(url, {
		headers: userId
			? {
					cookie: await mintSessionCookie(
						{ auth, secret: ENV.BETTER_AUTH_SECRET },
						userId
					),
				}
			: {},
	});
}

/* ---------------------------------- tests --------------------------------- */

describe("a ticket from Discord", () => {
	test("belongs to the linked account, is marked Discord and keeps its picture", async () => {
		const res = await fromDiscord(ID.alpha, {
			details: "Open the map twice",
			files: [file("shot.png"), file("setup.exe"), file("gone.png")],
			kind: "bug",
			message: "The map does not load",
		});
		expect(res.status).toBe(200);
		expect(res.body.skipped).toEqual([
			{ name: "setup.exe", reason: "type" },
			{ name: "gone.png", reason: "download" },
		]);
		const number = numberOf(res.body);
		expect(res.body.ticket?.url).toEndWith(`/tickets/${number}`);

		const { ticket } = await getTicketThread(number, staff, true);
		expect(ticket.source).toBe("discord");
		expect(ticket.attachments).toHaveLength(1);
		const [shot] = ticket.attachments;
		expect(shot).toMatchObject({ contentType: "image/png", name: "shot.png" });

		const url = shot?.url ?? "";
		const mine = await download(url, userIds.Alpha);
		expect(mine.status).toBe(200);
		expect(mine.headers.get("content-type")).toBe("image/png");
		// Nothing in a file may run, and the browser may not guess its type.
		expect(mine.headers.get("content-security-policy")).toContain(
			"default-src 'none'"
		);
		expect(mine.headers.get("x-content-type-options")).toBe("nosniff");
		expect(Buffer.from(await mine.arrayBuffer()).equals(PNG)).toBe(true);
		// Nobody else learns that the file exists; staff can open it.
		expect((await download(url, userIds.Bravo)).status).toBe(404);
		expect((await download(url)).status).toBe(401);
		await UserModel.updateOne({ _id: userIds.Hidden }, { role: "mod" });
		expect((await download(url, userIds.Hidden)).status).toBe(200);
	});

	test("a file from anywhere but Discord is not fetched", async () => {
		const before = fetched.length;
		const res = await fromDiscord(ID.alpha, {
			files: [{ name: "a.png", size: 10, url: "http://127.0.0.1:27017/a.png" }],
			kind: "ticket",
			message: `${"x".repeat(78)}😀😀\nsecond line`,
		});
		expect(res.body.skipped).toEqual([{ name: "a.png", reason: "download" }]);
		expect(fetched.length).toBe(before);
		const doc = await SupportTicketModel.findOne({
			number: numberOf(res.body),
		}).lean();
		expect(doc?.subject).toBe(`${"x".repeat(78)}…`);
		expect(doc?.attachments ?? []).toHaveLength(0);
	});

	test("an account that is not linked opens nothing", async () => {
		const before = await openedCount();
		const res = await fromDiscord(ID.nobody, {
			files: [file("shot.png")],
			kind: "bug",
			message: "hello",
		});
		expect(res.body).toEqual({
			skipped: [],
			status: "not_linked",
			ticket: null,
		});
		expect(await openedCount()).toBe(before);
		expect(
			(await fromDiscord(undefined, { kind: "bug", message: "x" })).status
		).toBe(400);
	});

	test("shares the website's limit of new tickets", async () => {
		const statuses: (string | undefined)[] = [];
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the count is per call
			const res = await fromDiscord(ID.bravo, {
				kind: "ticket",
				message: `m${i}`,
				subject: `s${i}`,
			});
			statuses.push(res.body.status);
		}
		expect(statuses).toEqual([
			...Array.from({ length: 5 }, () => "opened"),
			"rate_limited",
		]);
		await RateLimitModel.deleteMany({});
	});
});

describe("staff answers on their way back", () => {
	test("a reply and a close wait for the Discord bot, once each", async () => {
		const { body } = await fromDiscord(ID.alpha, {
			kind: "ticket",
			message: "Where is my item?",
			subject: "Missing item",
		});
		const number = numberOf(body);
		await replyToTicket(number, staff, "It is in your backpack.", {
			asStaff: true,
		});
		// The player's own reply is not sent back to the player.
		await replyToTicket(
			number,
			{ name: "Alpha", role: "user", steamId: null, userId: userIds.Alpha },
			"Thanks"
		);
		await closeTicket(number, staff, { asStaff: true });

		const first = (await relay("/claim")).body.relays ?? [];
		expect(first.map((r) => [r.target, r.ticket])).toEqual([
			[ID.alpha, number],
			[ID.alpha, number],
		]);
		expect(first[0]?.text).toContain("It is in your backpack.");
		expect(first[1]?.text).toContain("was closed by staff");
		// Held for the one who fetched them.
		expect((await relay("/claim")).body.relays).toEqual([]);

		const id = first[0]?.id ?? "";
		expect((await relay(`/${id}`, { sent: true })).body).toEqual({
			recorded: true,
		});
		expect((await relay(`/${id}`, { sent: true })).body).toEqual({
			recorded: false,
		});
		// The unreported one comes back after its claim runs out.
		const later = new Date(Date.now() + RELAY_CLAIM_MS + 1000);
		expect((await claimRelays("discord", later)).map((r) => r.id)).toEqual([
			first[1]?.id ?? "",
		]);
		// The Steam bot can neither see nor settle Discord's rows.
		expect(
			(await fromSteam(`/relays/${first[1]?.id}`, { sent: true })).body.recorded
		).toBe(false);
	});

	test("a refused answer, and one tried too often, are given up", async () => {
		const { body } = await fromDiscord(ID.alpha, {
			kind: "ticket",
			message: "Hello?",
			subject: "Given up",
		});
		const number = numberOf(body);
		const stateOf = async (id: string) =>
			(await SupportRelayModel.findById(id).lean())?.state;
		const mine = async () =>
			((await relay("/claim")).body.relays ?? []).find(
				(r) => r.ticket === number
			)?.id ?? "";

		await replyToTicket(number, staff, "One", { asStaff: true });
		const refused = await mine();
		expect((await relay(`/${refused}`, { sent: false })).body).toEqual({
			recorded: true,
		});
		expect(await stateOf(refused)).toBe("failed");

		await replyToTicket(number, staff, "Two", { asStaff: true });
		const spent = await mine();
		const $set = {
			attempts: SUPPORT_RELAY_MAX_ATTEMPTS,
			claimedUntil: new Date(0),
		};
		await SupportRelayModel.updateOne({ _id: spent }, { $set });
		const next = await claimRelays("discord");
		expect(next.map((r) => r.id)).not.toContain(spent);
		expect(await stateOf(spent)).toBe("failed");
	});

	test("a ticket from the website sends nothing", async () => {
		const before = await SupportRelayModel.countDocuments();
		const { createUserTicket } = await import("./tickets");
		const { number } = await createUserTicket(
			{ name: "Alpha", role: "user", steamId: null, userId: userIds.Alpha },
			{ category: "General", message: "m", subject: "s" }
		);
		await replyToTicket(number, staff, "hi", { asStaff: true });
		expect(await SupportRelayModel.countDocuments()).toBe(before);
		const { ticket } = await getTicketThread(number, staff, true);
		expect(ticket.source).toBe("site");
	});
});

describe("a ticket from Steam chat", () => {
	test("goes to the account of that Steam id, and the answer to that chat", async () => {
		const steamId = steamIds.Alpha;
		const { body, status } = await fromSteam("/tickets", {
			kind: "bug",
			message: "Trade got stuck",
			steamId,
		});
		expect(status).toBe(200);
		const number = numberOf(body);
		const { ticket } = await getTicketThread(number, staff, true);
		expect(ticket.source).toBe("steam");
		await replyToTicket(number, staff, "Looking into it", { asStaff: true });
		const { relays } = (await fromSteam("/relays/claim")).body;
		expect(relays).toMatchObject([{ target: steamId, ticket: number }]);
	});

	test("needs the bot's own token, and a Steam account known to the site", async () => {
		const ask = { kind: "bug", message: "m", steamId: "76561198399999999" };
		expect((await fromSteam("/tickets", ask)).body.status).toBe("not_linked");
		expect((await fromSteam("/tickets", ask, "x".repeat(40))).status).toBe(401);
	});
});

describe("a bot that sends the same ticket again (#804)", () => {
	/** Eight copies at once: one ticket, and every answer that got one names it. */
	async function eightAtOnce(
		send: () => Promise<{ body: Answer; status: number }>
	) {
		await RateLimitModel.deleteMany({});
		const before = await openedCount();
		const answers = await Promise.all(Array.from({ length: 8 }, send));
		expect(await openedCount()).toBe(before + 1);
		const done = answers.filter((a) => a.status === 200);
		expect(done.length).toBeGreaterThanOrEqual(1);
		const numbers = new Set(done.map((a) => numberOf(a.body)));
		expect(numbers.size).toBe(1);
		// The others were told to wait, never given a second ticket.
		for (const a of answers.filter((x) => x.status !== 200)) {
			expect(a.status).toBe(409);
			expect(a.body.error?.code).toBe("IN_PROGRESS");
		}
		// Sent again later: the first answer, still one ticket.
		const again = await send();
		expect(again.status).toBe(200);
		expect(numberOf(again.body)).toBe([...numbers][0] ?? -1);
		expect(await openedCount()).toBe(before + 1);
	}

	test("from Discord, twice in a row: one ticket, the same answer", async () => {
		await RateLimitModel.deleteMany({});
		const key = randomUUID();
		const ask = {
			files: [],
			kind: "ticket",
			message: "Twice",
			subject: "Twice",
		};
		const before = await openedCount();
		const first = await fromDiscordKeyed(ID.alpha, ask, key);
		const second = await fromDiscordKeyed(ID.alpha, ask, key);
		expect(second).toEqual(first);
		expect(await openedCount()).toBe(before + 1);
		// Another request under that key is refused, not opened.
		const other = await fromDiscordKeyed(
			ID.alpha,
			{ ...ask, message: "Other" },
			key
		);
		expect(other.status).toBe(409);
		expect(await openedCount()).toBe(before + 1);
		// A new key is a new ticket.
		const fresh = await fromDiscordKeyed(ID.alpha, ask, randomUUID());
		expect(numberOf(fresh.body)).not.toBe(numberOf(first.body));
	});

	test("from Discord, eight at once: one ticket", async () => {
		const key = randomUUID();
		await eightAtOnce(() =>
			fromDiscordKeyed(
				ID.alpha,
				{ files: [file("race.png")], kind: "bug", message: "Race" },
				key
			)
		);
	});

	test("from Steam chat, twice and eight at once: one ticket", async () => {
		await RateLimitModel.deleteMany({});
		const ask = { kind: "bug", message: "Twice", steamId: steamIds.Alpha };
		const key = randomUUID();
		const before = await openedCount();
		const first = await fromSteam("/tickets", ask, CHAT_TOKEN, key);
		const second = await fromSteam("/tickets", ask, CHAT_TOKEN, key);
		expect(second).toEqual(first);
		expect(await openedCount()).toBe(before + 1);
		const race = randomUUID();
		await eightAtOnce(() =>
			fromSteam("/tickets", { ...ask, message: "Race" }, CHAT_TOKEN, race)
		);
	});
});

test("files of deleted tickets are swept, files of kept tickets stay", async () => {
	const { body } = await fromDiscord(ID.alpha, {
		files: [file("kept.png")],
		kind: "bug",
		message: "kept",
	});
	const kept = numberOf(body);
	await RateLimitModel.deleteMany({});
	const gone = await fromDiscord(ID.alpha, {
		files: [file("orphan.png")],
		kind: "bug",
		message: "deleted later",
	});
	await BugReportModel.deleteOne({ number: numberOf(gone.body) });
	// Too young to be touched today.
	expect(await sweepTicketFiles()).toBe(0);
	expect(await sweepTicketFiles(new Date(Date.now() + 25 * 3_600_000))).toBe(1);
	const { ticket } = await getTicketThread(kept, staff, true);
	const url = ticket.attachments[0]?.url ?? "";
	expect((await download(url, userIds.Alpha)).status).toBe(200);
});
