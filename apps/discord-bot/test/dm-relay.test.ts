// Staff answers sent as DMs by the presence service, against a fake backend
// and a fake Discord.
import { describe, expect, test } from "bun:test";

import { createDmRelay, relayConfig } from "../src/dm-relay";

const API_TOKEN = "a".repeat(40);
const BOT_TOKEN = "fake-bot-token-never-logged";
const SITE = "https://hype.example.com";
const noFile = {
	readFile: () => {
		throw new Error("ENOENT");
	},
};

const relay = (n: number, text = "Staff replied") => ({
	id: String(n).padStart(24, "0"),
	target: `10000000000000000${n}`,
	text,
	ticket: n,
});

interface Sent {
	auth: string | null;
	body: Record<string, unknown>;
	path: string;
}

/** `discord` gives the status of each Discord call, by path. */
function setup(
	relays: unknown[],
	discord: (path: string) => number = () => 200,
	claimStatus = 200,
	/** Discord's error code when it refuses. */
	code?: number
) {
	const sent: Sent[] = [];
	const logs: string[] = [];
	const job = createDmRelay({
		baseUrl: SITE,
		botToken: BOT_TOKEN,
		fetch: (input, init) => {
			const url = new URL(input);
			const path =
				url.origin === SITE
					? url.pathname.replace("/api/discord/bot/relays", "")
					: url.pathname.replace("/api/v10", "");
			sent.push({
				auth: new Headers(init?.headers).get("authorization"),
				body: JSON.parse(String(init?.body)),
				path,
			});
			if (path === "/claim") {
				return Promise.resolve(
					Response.json({ relays }, { status: claimStatus })
				);
			}
			if (url.origin === SITE) {
				return Promise.resolve(Response.json({ recorded: true }));
			}
			return Promise.resolve(
				Response.json(
					{ code, id: "500000000000000001" },
					{ status: discord(path) }
				)
			);
		},
		log: (line) => logs.push(line),
		token: API_TOKEN,
	});
	const reports = () =>
		sent
			.filter((s) => s.path.startsWith("/0000"))
			.map((s) => [s.path.slice(-1), s.body.sent]);
	return { job, logs, reports, sent };
}

describe("relayConfig", () => {
	test("is off without settings, and needs both the address and the token", () => {
		expect(relayConfig({}, noFile)).toEqual({ config: null });
		expect(
			relayConfig({ BACKEND_URL: SITE, BOT_API_TOKEN: API_TOKEN }, noFile)
		).toEqual({ config: { baseUrl: SITE, token: API_TOKEN } });
		expect(
			relayConfig(
				{ BACKEND_URL: SITE, BOT_API_TOKEN_FILE: "/run/secrets/x" },
				{ readFile: () => `${API_TOKEN}\n` }
			)
		).toEqual({ config: { baseUrl: SITE, token: API_TOKEN } });
		for (const env of [
			{ BACKEND_URL: SITE },
			{ BOT_API_TOKEN: API_TOKEN },
			{ BACKEND_URL: "http://api:3000", BOT_API_TOKEN: API_TOKEN },
			{ BACKEND_URL: SITE, BOT_API_TOKEN: "short" },
			{ BACKEND_URL: SITE, BOT_API_TOKEN_FILE: "/missing" },
			{
				BACKEND_URL: SITE,
				BOT_API_TOKEN: API_TOKEN,
				BOT_API_TOKEN_FILE: "/x",
			},
		]) {
			const result = relayConfig(env, noFile);
			expect("problem" in result).toBe(true);
			expect(JSON.stringify(result)).not.toContain(API_TOKEN);
		}
	});
});

describe("the DM relay", () => {
	test("sends each answer as a DM that pings nobody, then reports it", async () => {
		const { job, logs, reports, sent } = setup([relay(1), relay(2)]);
		await job.pass();
		expect(sent.slice(0, 4).map((s) => [s.path, s.auth])).toEqual([
			["/claim", `Bearer ${API_TOKEN}`],
			["/users/@me/channels", `Bot ${BOT_TOKEN}`],
			["/channels/500000000000000001/messages", `Bot ${BOT_TOKEN}`],
			[`/${relay(1).id}`, `Bearer ${API_TOKEN}`],
		]);
		expect(sent[1]?.body).toEqual({ recipient_id: relay(1).target });
		expect(sent[2]?.body).toEqual({
			allowed_mentions: { parse: [] },
			content: "Staff replied",
			enforce_nonce: true,
			flags: 4,
			nonce: relay(1).id,
		});
		expect(reports()).toEqual([
			["1", true],
			["2", true],
		]);
		const all = logs.join("\n");
		for (const secret of [API_TOKEN, BOT_TOKEN, relay(1).target, "replied"]) {
			expect(all).not.toContain(secret);
		}
	});

	test("a guild invite carries Accept and Decline", async () => {
		const invite = "65f0000000000000000000b1";
		const { job, logs, reports, sent } = setup([
			{ ...relay(1, "Bravo invited you"), guildInvite: invite },
			{ ...relay(2), guildInvite: "../x" },
		]);
		await job.pass();
		expect(sent[2]?.body.components).toEqual([
			{
				components: [
					{
						custom_id: `guild-invite:accept:${invite}`,
						label: "Accept",
						style: 3,
						type: 2,
					},
					{
						custom_id: `guild-invite:decline:${invite}`,
						label: "Decline",
						style: 2,
						type: 2,
					},
				],
				type: 1,
			},
		]);
		expect(reports()).toEqual([["1", true]]);
		expect(logs).toEqual(["presence: sent a guild invite as a DM"]);
	});

	test("closed DMs are reported as not sent, and the next one still goes out", async () => {
		let messages = 0;
		const { job, reports } = setup([relay(1), relay(2)], (path) => {
			if (!path.endsWith("/messages")) {
				return 200;
			}
			messages += 1;
			return messages === 1 ? 403 : 200;
		});
		await job.pass();
		expect(reports()).toEqual([
			["1", false],
			["2", true],
		]);
	});

	test("the log tells closed DMs from another refusal, and never the player", async () => {
		const line = async (code: number) => {
			const { job, logs } = setup([relay(1)], () => 403, 200, code);
			await job.pass();
			return logs;
		};
		expect(await line(50_007)).toEqual([
			"presence: a staff answer could not be delivered (DMs closed)",
		]);
		expect(await line(20_026)).toEqual([
			"presence: a staff answer could not be delivered (discord answered 403, code 20026)",
		]);
	});

	test("an outage reports nothing, stops after three, and is logged once", async () => {
		const { job, logs, reports, sent } = setup(
			[1, 2, 3, 4, 5].map((n) => relay(n)),
			() => 503
		);
		await job.pass();
		await job.pass();
		expect(reports()).toEqual([]);
		expect(sent.filter((s) => s.path === "/users/@me/channels")).toHaveLength(
			6
		);
		expect(logs).toEqual([
			"presence: staff answers are waiting: discord answered 503",
		]);
	});

	test("what an outage left untried is given back", async () => {
		const down = setup(
			[1, 2, 3, 4, 5].map((n) => relay(n)),
			() => 503
		);
		await down.job.pass();
		const released = () => down.sent.filter((s) => s.path === "/release");
		expect(released().map((s) => s.body)).toEqual([
			{ ids: [relay(4).id, relay(5).id] },
		]);
		const all = setup(
			[1, 2, 3].map((n) => relay(n)),
			() => 503
		);
		await all.job.pass();
		expect(all.sent.map((s) => s.path)).not.toContain("/release");
	});

	test("a refused backend token and odd rows never throw", async () => {
		const refused = setup([relay(1)], undefined, 401);
		await refused.job.pass();
		expect(refused.logs).toEqual([
			"presence: staff answers are waiting: backend answered 401",
		]);
		const odd = setup([null, {}, { ...relay(1), target: "../x" }]);
		await odd.job.pass();
		expect(odd.sent.map((s) => s.path)).toEqual(["/claim"]);
	});
});
