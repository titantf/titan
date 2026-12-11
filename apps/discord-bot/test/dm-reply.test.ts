// The DM help card of the presence service: who gets it, how often, and what
// it says.
import { describe, expect, test } from "bun:test";

import { COMMAND_DEFINITIONS } from "../src/definitions";
import {
	createDmHelp,
	GLOBAL_PER_MINUTE,
	helpCard,
	USER_COOLDOWN_MS,
} from "../src/dm-reply";

const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.fake01.do-not-log-this-token-value";
const API = "https://discord.test/api/v10";
const APP_ID = "400000000000000001";
const BOT_ID = "400000000000000002";
const USER_ID = "100000000000000001";
const CHANNEL_ID = "500000000000000001";

function setup() {
	let now = 1_000_000;
	const sent: { auth: string | null; body: string; url: string }[] = [];
	const logs: string[] = [];
	const help = createDmHelp({
		apiBase: API,
		fetch: (url, init) => {
			const headers = new Headers(init?.headers);
			if (url.endsWith("/commands")) {
				return Promise.resolve(
					Response.json(
						COMMAND_DEFINITIONS.map((c, i) => ({
							id: `60000000000000000${i}`,
							name: c.name,
						}))
					)
				);
			}
			sent.push({
				auth: headers.get("authorization"),
				body: String(init?.body),
				url,
			});
			return Promise.resolve(new Response("{}", { status: 200 }));
		},
		log: (line) => logs.push(line),
		now: () => now,
		token: TOKEN,
	});
	const message = (over: Record<string, unknown> = {}) =>
		help.onEvent("MESSAGE_CREATE", {
			author: { id: USER_ID },
			channel_id: CHANNEL_ID,
			content: "hi",
			type: 0,
			...over,
		});
	const ready = () =>
		help.onEvent("READY", {
			application: { id: APP_ID },
			session_id: "s",
			user: { bot: true, id: BOT_ID },
		});
	return {
		advance: (ms: number) => {
			now += ms;
		},
		help,
		logs,
		message,
		ready,
		sent,
	};
}

describe("DM help card", () => {
	test("a DM gets the card, with clickable commands once READY gave the ids", async () => {
		const t = setup();
		t.ready();
		await t.help.settled();
		t.message();
		await t.help.settled();
		expect(t.sent).toHaveLength(1);
		expect(t.sent[0]?.url).toBe(`${API}/channels/${CHANNEL_ID}/messages`);
		expect(t.sent[0]?.auth).toBe(`Bot ${TOKEN}`);
		const body = JSON.parse(t.sent[0]?.body ?? "{}");
		expect(body.allowed_mentions).toEqual({ parse: [] });
		const text: string = body.embeds[0].description;
		for (const [i, c] of COMMAND_DEFINITIONS.entries()) {
			expect(text).toContain(`</${c.name}:60000000000000000${i}>`);
		}
	});

	test("without the ids the commands are listed as plain /names", () => {
		const text = helpCard(new Map(), "titan.tf")
			.embeds.map((e) => e.description)
			.join("\n");
		for (const c of COMMAND_DEFINITIONS) {
			expect(text).toContain(`/${c.name} · ${c.description}`);
		}
	});

	test("server messages, bots, itself, webhooks and system messages get nothing", async () => {
		const t = setup();
		t.ready();
		t.message({ guild_id: "300000000000000001" });
		t.message({ author: { bot: true, id: "100000000000000002" } });
		t.message({ author: { id: BOT_ID } });
		t.message({ author: { id: "100000000000000003", system: true } });
		t.message({ webhook_id: "700000000000000001" });
		t.message({ type: 7 });
		t.message({ author: { id: "not-an-id" } });
		t.message({ channel_id: "../../guilds" });
		await t.help.settled();
		expect(t.sent).toHaveLength(0);
	});

	test("one card per user per cooldown, replies included", async () => {
		const t = setup();
		t.message();
		t.message({ type: 19 });
		t.advance(USER_COOLDOWN_MS - 1);
		t.message();
		await t.help.settled();
		expect(t.sent).toHaveLength(1);
		t.advance(1);
		t.message({ type: 19 });
		await t.help.settled();
		expect(t.sent).toHaveLength(2);
	});

	test("at most GLOBAL_PER_MINUTE cards a minute for everyone together", async () => {
		const t = setup();
		const user = (n: number) => ({
			author: { id: String(100_000_000_000_001_000n + BigInt(n)) },
		});
		for (let n = 0; n < GLOBAL_PER_MINUTE + 5; n += 1) {
			t.message(user(n));
		}
		await t.help.settled();
		expect(t.sent).toHaveLength(GLOBAL_PER_MINUTE);
		t.advance(60_000);
		t.message(user(GLOBAL_PER_MINUTE + 1));
		await t.help.settled();
		expect(t.sent).toHaveLength(GLOBAL_PER_MINUTE + 1);
	});

	test("logs hold no token, user id or channel id", async () => {
		const t = setup();
		t.ready();
		t.message();
		await t.help.settled();
		expect(t.logs.length).toBeGreaterThan(0);
		const all = t.logs.join("\n");
		for (const secret of [TOKEN, USER_ID, CHANNEL_ID]) {
			expect(all).not.toContain(secret);
		}
	});
});
