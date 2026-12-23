// Filling the event form from a Discord event (#1148): which links are read,
// what of the Discord event goes into which field, and what a player is told
// when it does not work. Discord is a fake here; nothing leaves the test.
import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import type { DiscordEventValues } from "@hype/contracts/events";

import {
	call,
	errorCode,
	makeUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { parseDiscordEventLink, readDiscordEvent } = await import(
	"../../services/events/discord-event"
);

const GUILD = "100000000000000001";
const EVENT = "200000000000000002";
const INVITE = `https://discord.gg/example?event=${EVENT}`;
const PAGE = `https://discord.com/events/${GUILD}/${EVENT}`;
const CONFIG = { guildId: GUILD, token: "example.bot.token" };

const discordEvent = (over: Record<string, unknown> = {}) => ({
	description: "Bring a friend.",
	entity_metadata: null,
	id: EVENT,
	image: "abc123",
	name: "Example Night",
	scheduled_end_time: null,
	scheduled_start_time: "2027-01-02T19:00:00+00:00",
	...over,
});

/** A Discord that answers every request with `body`, and keeps the requests. */
function discord(body: unknown, status = 200) {
	const asked: { authorization?: string; url: string }[] = [];
	const fetchImpl = (url: string, init: RequestInit) => {
		const headers = init.headers as Record<string, string>;
		asked.push({ authorization: headers.authorization, url });
		return Promise.resolve(Response.json(body, { status }));
	};
	return { asked, fetchImpl };
}

const fromInvite = (over: Record<string, unknown>) =>
	readDiscordEvent(INVITE, {
		config: null,
		fetchImpl: discord({ guild_scheduled_event: discordEvent(over) }).fetchImpl,
	});

const codeOf = (promise: Promise<unknown>) =>
	promise.then(
		() => null,
		(error: { code?: string }) => error.code
	);

afterAll(tearDown, 60_000);

describe("links", () => {
	test("reads an invite with an event and an event page", () => {
		const invite = { code: "example", eventId: EVENT, kind: "invite" } as const;
		for (const link of [
			INVITE,
			` ${INVITE} `,
			`discord.gg/example?event=${EVENT}`,
			`https://discord.com/invite/example?event=${EVENT}`,
		]) {
			expect(parseDiscordEventLink(link)).toEqual(invite);
		}
		const page = { eventId: EVENT, guildId: GUILD, kind: "server" } as const;
		expect(parseDiscordEventLink(PAGE)).toEqual(page);
		expect(
			parseDiscordEventLink(`https://ptb.discord.com/events/${GUILD}/${EVENT}`)
		).toEqual(page);
	});

	test("nothing else counts", () => {
		for (const link of [
			"",
			"example night",
			"https://discord.gg/example",
			"https://discord.gg/example?event=12",
			`https://discord.com/events/${GUILD}`,
			`https://discord.com/channels/${GUILD}/${EVENT}`,
			`https://discord.gg.example.org/example?event=${EVENT}`,
			`https://example.org/events/${GUILD}/${EVENT}`,
			`https://discord.gg/..%2Fusers?event=${EVENT}`,
		]) {
			expect(parseDiscordEventLink(link)).toBeNull();
		}
	});
});

describe("what fills in", () => {
	test("an invite is read without the bot's token", async () => {
		const { asked, fetchImpl } = discord({
			guild_scheduled_event: discordEvent(),
		});
		const values = await readDiscordEvent(INVITE, {
			config: CONFIG,
			fetchImpl,
		});
		expect(values).toEqual({
			banner: `https://cdn.discordapp.com/guild-events/${EVENT}/abc123.png?size=1024`,
			description: "Bring a friend.",
			endAt: null,
			link: INVITE,
			serverIp: "",
			startAt: "2027-01-02T19:00:00.000Z",
			title: "Example Night",
		});
		expect(asked).toEqual([
			{
				authorization: undefined,
				url: `https://discord.com/api/v10/invites/example?guild_scheduled_event_id=${EVENT}`,
			},
		]);
	});

	test("an event page of our own server is read with the bot", async () => {
		const { asked, fetchImpl } = discord(
			discordEvent({ scheduled_end_time: "2027-01-02T21:30:00+00:00" })
		);
		const values = await readDiscordEvent(PAGE, { config: CONFIG, fetchImpl });
		expect(values.endAt).toBe("2027-01-02T21:30:00.000Z");
		expect(values.link).toBe(PAGE);
		expect(asked).toEqual([
			{
				authorization: "Bot example.bot.token",
				url: `https://discord.com/api/v10/guilds/${GUILD}/scheduled-events/${EVENT}`,
			},
		]);
	});

	test("the place is the server, the link, or a line in the details", async () => {
		const at = (location: string) =>
			fromInvite({ entity_metadata: { location } });
		expect((await at("connect 192.0.2.1:27015")).serverIp).toBe(
			"192.0.2.1:27015"
		);
		expect((await at("https://example.org/night")).link).toBe(
			"https://example.org/night"
		);
		const named = await at("Example Hall");
		expect(named.description).toBe("Bring a friend.\n\nWhere: Example Hall");
		expect([named.link, named.serverIp]).toEqual([INVITE, ""]);
	});

	test("Discord's own codes become plain text", async () => {
		const { description } = await fromInvite({
			description: "**Go** <:party:1234> <@&5678> at <t:1798916400:F>",
		});
		expect(description).toBe("**Go** :party:  at 2 Jan 2027, 19:00 UTC");
	});

	test("an event without details or a picture leaves both empty", async () => {
		const values = await fromInvite({ description: null, image: null });
		expect([values.banner, values.description]).toEqual(["", ""]);
	});
});

describe("when it does not work", () => {
	test("another server's event page is refused without asking Discord", async () => {
		const { asked, fetchImpl } = discord(discordEvent());
		const other = { ...CONFIG, guildId: "100000000000000009" };
		for (const config of [other, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after another
			const code = await codeOf(readDiscordEvent(PAGE, { config, fetchImpl }));
			expect(code).toBe("INVALID_LINK");
		}
		expect(asked).toEqual([]);
	});

	test("gone, busy and unreachable each have their answer", async () => {
		const read = (fetchImpl: ReturnType<typeof discord>["fetchImpl"]) =>
			codeOf(readDiscordEvent(INVITE, { config: null, fetchImpl }));
		expect(await read(discord({}, 404).fetchImpl)).toBe("NOT_FOUND");
		// The invite works, the event on it is over.
		expect(await read(discord({ code: "example" }).fetchImpl)).toBe(
			"NOT_FOUND"
		);
		expect(await read(discord({}, 429).fetchImpl)).toBe("UNAVAILABLE");
		expect(await read(() => Promise.reject(new Error("offline")))).toBe(
			"UNAVAILABLE"
		);
	});
});

describe("GET /api/events/discord", () => {
	const path = (link: string) =>
		`/api/events/discord?${new URLSearchParams({ link })}`;
	let fetchSpy: ReturnType<typeof spyOn> | undefined;
	afterEach(() => fetchSpy?.mockRestore());

	test("answers a signed-in player with the form values", async () => {
		const player = await makeUser();
		fetchSpy = spyOn(globalThis, "fetch").mockImplementation((() =>
			Promise.resolve(
				Response.json({ guild_scheduled_event: discordEvent() })
			)) as unknown as typeof fetch);
		const res = await call("GET", path(INVITE), player);
		expect(res.status).toBe(200);
		expect(((await res.json()) as DiscordEventValues).title).toBe(
			"Example Night"
		);
	});

	test("needs a player, and a Discord event link", async () => {
		expect((await call("GET", path(INVITE), null)).status).toBe(401);
		const player = await makeUser();
		const res = await call("GET", path("https://example.org"), player);
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("INVALID_LINK");
	});
});
