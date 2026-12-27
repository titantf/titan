// The live server list in #servers (server-board.ts), against a fake backend
// and a fake Discord: its settings, the card, and when it posts or edits.
import { describe, expect, test } from "bun:test";

import {
	BOARD_REFRESH_MS,
	BOARD_TITLE,
	type BoardView,
	boardConfig,
	boardMessage,
	createServerBoard,
	parseView,
} from "../src/server-board";

const CHANNEL = "856000000000000001";
const BOT_ID = "700000000000000001";
const BOT_TOKEN = "fake-bot-token-never-logged";
const API_TOKEN = "y".repeat(40);
const SITE = "https://titan.example.com";
const START = Date.parse("2026-12-18T12:00:00Z");
/** Anything that looks like a Discord id. */
const AN_ID = /\d{15}/;

const server = (n: number, players = 10) => ({
	bots: 0,
	countryCode: "sg",
	id: `s${n}`,
	map: "mvm_rottenburg",
	name: `Titan #${n} | MvM`,
	players,
	slots: 32,
});

const VIEW: BoardView = {
	online: 22,
	servers: [server(1, 12), { ...server(2), bots: 3, countryCode: null }],
	statusKnown: true,
};

interface Call {
	body: unknown;
	method: string;
	url: string;
}

/** A fake backend and Discord. `rows` are the channel's recent messages. */
function fakeWorld(opts: {
	deleted?: boolean;
	/** Discord makes the post, but its answer never arrives. */
	noAnswer?: boolean;
	postStatus?: number;
	rows?: unknown[];
	views: BoardView[];
}) {
	const calls: Call[] = [];
	let viewAt = 0;
	const fetch = (url: string, init: RequestInit = {}) => {
		const method = init.method ?? "GET";
		calls.push({
			body: init.body ? JSON.parse(String(init.body)) : null,
			method,
			url,
		});
		const json = (body: unknown, status = 200) =>
			Promise.resolve(Response.json(body, { status }));
		if (url === `${SITE}/api/discord/bot/servers`) {
			const view = opts.views[Math.min(viewAt, opts.views.length - 1)];
			viewAt += 1;
			return json(view);
		}
		if (url.endsWith("/users/@me")) {
			return json({ id: BOT_ID });
		}
		if (url.includes("/messages?limit=")) {
			return json(opts.rows ?? []);
		}
		if (method === "PATCH") {
			return opts.deleted
				? json({ message: "Unknown Message" }, 404)
				: json({ id: url.split("/").at(-1) });
		}
		if (opts.noAnswer) {
			return Promise.reject(new DOMException("timed out", "TimeoutError"));
		}
		return json({ id: "990000000000000001" }, opts.postStatus ?? 200);
	};
	return { calls, fetch };
}

function board(world: ReturnType<typeof fakeWorld>, clock = { at: START }) {
	const lines: string[] = [];
	const made = createServerBoard({
		backend: { baseUrl: `${SITE}/`, token: API_TOKEN },
		botToken: BOT_TOKEN,
		channelId: CHANNEL,
		fetch: world.fetch,
		log: (line) => lines.push(line),
		now: () => new Date(clock.at),
	});
	return { clock, lines, made };
}

const writes = (calls: Call[]) =>
	calls.filter((c) => c.method === "POST" || c.method === "PATCH");

describe("boardConfig", () => {
	test("is off by default and needs a channel id", () => {
		expect(boardConfig({})).toEqual({ channelId: null });
		expect(
			boardConfig({ DISCORD_SERVER_BOARD_CHANNEL: ` ${CHANNEL} ` })
		).toEqual({ channelId: CHANNEL });
		expect(
			"problem" in boardConfig({ DISCORD_SERVER_BOARD_CHANNEL: "#servers" })
		).toBe(true);
	});
});

describe("boardMessage", () => {
	test("shows each server with its map, players and a join button", () => {
		const body = boardMessage(VIEW, SITE, new Date(START)) as {
			allowed_mentions: unknown;
			components: { components: { label: string; url: string }[] }[];
			embeds: {
				description: string;
				fields: { inline: boolean; name: string; value: string }[];
				title: string;
				url: string;
			}[];
		};
		const [card] = body.embeds;
		expect(card?.title).toBe(BOARD_TITLE);
		expect(card?.url).toBe(`${SITE}/servers`);
		expect(card?.description).toBe("**22 players** online");
		expect(card?.fields[0]).toEqual({
			inline: false,
			name: ":flag_sg: Titan \\#1 \\| MvM",
			value: "mvm\\_rottenburg · 12 / 32 players",
		});
		expect(card?.fields[1]?.name).toBe("Titan \\#2 \\| MvM");
		expect(card?.fields[1]?.value).toEndWith("· 3 bots");
		expect(body.allowed_mentions).toEqual({ parse: [] });
		const buttons = body.components[0]?.components ?? [];
		expect(buttons.map((b) => b.label)).toEqual([
			"All servers",
			"Join Titan #1 | MvM",
			"Join Titan #2 | MvM",
		]);
		expect(buttons[1]?.url).toBe(`${SITE}/api/servers/s1/connect`);
	});

	test("keeps to ten servers and five buttons, and says when the check is down", () => {
		const many = {
			online: 0,
			servers: Array.from({ length: 14 }, (_, i) => server(i, 0)),
			statusKnown: true,
		};
		const big = boardMessage(many, SITE, new Date(START)) as {
			components: { components: unknown[] }[];
			embeds: { description: string; fields: unknown[] }[];
		};
		expect(big.embeds[0]?.fields).toHaveLength(10);
		expect(big.components[0]?.components).toHaveLength(5);
		expect(big.embeds[0]?.description).toContain("4 more servers on the site");
		const down = boardMessage(
			{ ...many, statusKnown: false },
			SITE,
			new Date(START)
		) as { embeds: { description: string; fields: unknown[] }[] };
		expect(down.embeds[0]?.fields).toHaveLength(0);
		expect(down.embeds[0]?.description).toContain("cannot reach the servers");
	});
});

describe("parseView", () => {
	test("takes the backend's list and refuses anything else", () => {
		expect(parseView(VIEW)).toEqual(VIEW);
		expect(parseView(null)).toBeNull();
		expect(parseView({ ...VIEW, online: "22" })).toBeNull();
		expect(
			parseView({ ...VIEW, servers: [{ ...server(1), players: null }] })
		).toBeNull();
	});
});

describe("createServerBoard", () => {
	test("posts once, then edits the same message only when the list changed", async () => {
		const changed = { ...VIEW, online: 23 };
		const world = fakeWorld({ views: [VIEW, VIEW, changed] });
		const { clock, lines, made } = board(world);
		await made.pass();
		await made.pass();
		clock.at += 60_000;
		await made.pass();
		const sent = writes(world.calls);
		expect(sent.map((c) => c.method)).toEqual(["POST", "PATCH"]);
		expect(sent[1]?.url).toEndWith(
			`/channels/${CHANNEL}/messages/990000000000000001`
		);
		expect(lines).toEqual(["presence: server list: posted"]);
	});

	test("finds its own list after a restart instead of posting a second one", async () => {
		const world = fakeWorld({
			rows: [
				{ author: { id: "1" }, embeds: [{ title: BOARD_TITLE }], id: "1" },
				{ author: { id: BOT_ID }, embeds: [{ title: BOARD_TITLE }], id: "42" },
			],
			views: [VIEW],
		});
		await board(world).made.pass();
		const sent = writes(world.calls);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.method).toBe("PATCH");
		expect(sent[0]?.url).toEndWith("/messages/42");
	});

	test("saves an unchanged list again after ten minutes, and posts anew when deleted", async () => {
		const world = fakeWorld({ deleted: true, views: [VIEW] });
		const { clock, made } = board(world);
		await made.pass();
		clock.at += BOARD_REFRESH_MS;
		await made.pass();
		expect(writes(world.calls).map((c) => c.method)).toEqual([
			"POST",
			"PATCH",
			"POST",
		]);
	});

	test("a new list whose answer never came is found again, not posted twice", async () => {
		const opts: Parameters<typeof fakeWorld>[0] = { views: [VIEW] };
		const world = fakeWorld(opts);
		const { clock, made } = board(world);
		await made.pass();
		clock.at += BOARD_REFRESH_MS;
		opts.deleted = true;
		opts.noAnswer = true;
		await made.pass();
		opts.deleted = false;
		opts.noAnswer = false;
		opts.rows = [
			{ author: { id: BOT_ID }, embeds: [{ title: BOARD_TITLE }], id: "42" },
		];
		await made.pass();
		const sent = writes(world.calls);
		expect(sent.map((c) => c.method)).toEqual([
			"POST",
			"PATCH",
			"POST",
			"PATCH",
		]);
		expect(sent.at(-1)?.url).toEndWith("/messages/42");
	});

	test("logs a refused post once, without any token or id", async () => {
		const world = fakeWorld({ postStatus: 403, views: [VIEW] });
		const { lines, made } = board(world);
		await made.pass();
		await made.pass();
		expect(lines).toEqual([
			"presence: warning: server list: Discord answered 403 posting the list",
		]);
		for (const line of lines) {
			expect(line).not.toContain(BOT_TOKEN);
			expect(line).not.toContain(API_TOKEN);
			expect(line).not.toMatch(AN_ID);
		}
	});
});
