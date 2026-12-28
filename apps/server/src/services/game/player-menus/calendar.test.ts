// The `!calendar` menu (#1954): what is on now and next, one event with its
// sign-up, which is the website's own (one answer per account), and the news.
//
// Run: bun test src/services/game/player-menus/calendar.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	CalendarPostModel,
	EventModel,
	EventRegistrationModel,
	ProfileModel,
	RateLimitModel,
	SeasonalEventModel,
	UserModel,
} from "@hype/db";
import {
	PlayerMenuActResponse,
	type PlayerMenuRow,
	PlayerMenuScreen,
} from "@hype/game-contract";

import type { App } from "../../../app";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"CalendarPost",
		"CalendarView",
		"EventRegistration",
		"RateLimit",
		"SeasonalEvent",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
});

/** Half a minute more, so that a slow test does not change the hours left. */
const inMs = (ms: number) => new Date(Date.now() + ms + MINUTE / 2);

const dayText = (at: Date, timeZone = "UTC") =>
	at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone });

async function seedEvent(more: Record<string, unknown> = {}): Promise<string> {
	const startAt = inMs(3 * HOUR);
	const event = await EventModel.create({
		canRegister: true,
		description: "Bring **friends** and [snacks](https://example.com).",
		endAt: new Date(startAt.getTime() + 2 * HOUR),
		startAt,
		title: "Trade night",
		...more,
	});
	return String(event._id);
}

const readPage = (page: string, steamId = A, from = sim) =>
	getJson<unknown>(
		from,
		`/players/${steamId}/menus/calendar?page=${encodeURIComponent(page)}`
	);

async function screenOf(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await readPage(page);
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const pick = (
	page: string,
	action: string,
	key: string = crypto.randomUUID(),
	steamId = A,
	from = sim
) =>
	from.request("POST", "/player-menu", {
		action,
		key,
		menu: "calendar",
		page,
		steamId,
	});

async function picked(page: string, action: string) {
	const answer = await pick(page, action);
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

const texts = (rows: PlayerMenuRow[]) => rows.map((row) => row.text);
const ids = (rows: PlayerMenuRow[]) => rows.map((row) => row.id);

const countsOf = async (id: string) =>
	(await EventModel.findById(id).lean())?.rsvpCounts;

async function userIdOfA(): Promise<string> {
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	return String(profile?.userId);
}

describe("the first page", () => {
	test("what is on now, then what is next, each with its time", async () => {
		const far = inMs(5 * DAY);
		await seedEvent({
			endAt: inMs(5 * DAY + HOUR),
			startAt: far,
			title: "Later",
		});
		await seedEvent();
		await seedEvent({
			endAt: inMs(2 * HOUR),
			startAt: inMs(-HOUR),
			title: "On now",
		});
		const screen = await screenOf();
		expect(screen).toMatchObject({ site: "/events", title: "Calendar" });
		expect(texts(screen.rows)).toEqual([
			"On now (2 h left)",
			"Trade night (in 3 h)",
			`Later (${dayText(far)})`,
		]);
	});

	test("a day is the player's own, as on the website", async () => {
		// New Year starts at 16:00 UTC: midnight of the next day in Singapore.
		const startAt = new Date(
			Math.floor(Date.now() / DAY) * DAY + 5 * DAY + 16 * HOUR
		);
		const id = await seedEvent({
			endAt: new Date(startAt.getTime() + 3 * DAY),
			startAt,
			title: "New Year",
		});
		const own = dayText(startAt, "Asia/Singapore");
		expect(own).not.toBe(dayText(startAt));
		expect(texts((await screenOf()).rows)).toEqual([
			`New Year (${dayText(startAt)})`,
		]);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "settings.timezone": "Asia/Singapore" } }
		);
		expect(texts((await screenOf()).rows)).toEqual([`New Year (${own})`]);
		const { text } = await screenOf(`e:${id}`);
		expect(text).toStartWith(`Starts on ${own}, in`);
	});

	test("hidden, rejected, past and far away events are left out, also the player's own", async () => {
		const hostId = await userIdOfA();
		const pending = await seedEvent({ hostId, pending: true });
		const deleted = await seedEvent({ deleted: true, hostId });
		await seedEvent({ endAt: inMs(-HOUR), startAt: inMs(-2 * HOUR) });
		await seedEvent({ endAt: inMs(201 * DAY), startAt: inMs(200 * DAY) });
		const screen = await screenOf();
		expect(screen.rows).toEqual([]);
		expect(screen.text).toBe("No events are planned right now.");
		expect((await readPage(`e:${pending}`)).status).toBe(404);
		expect((await readPage(`e:${deleted}`)).status).toBe(404);
	});

	test("a series shows only its next event", async () => {
		const parentId = await seedEvent({ repeatInterval: "day" });
		await seedEvent({
			endAt: inMs(DAY + 5 * HOUR),
			parentId,
			startAt: inMs(DAY + 3 * HOUR),
		});
		expect(ids((await screenOf()).rows)).toEqual([`e:${parentId}`]);
	});

	test("a long name is cut, not its time", async () => {
		await seedEvent({ title: "The {red}very long name of a community event" });
		const [row] = (await screenOf()).rows;
		expect(row?.text).toBe("The very long name of.. (in 3 h)");
	});
});

describe("one event", () => {
	test("its time, its text without markup and the sign-up", async () => {
		const id = await seedEvent({ serverIp: "203.0.113.7:27015" });
		const screen = await screenOf(`e:${id}`);
		expect(screen).toMatchObject({
			site: `/events/${id}`,
			title: "Calendar -> Trade night",
		});
		expect(screen.text).toContain("Starts in 3 h. Lasts 2 h.");
		expect(screen.text).toContain("30 minutes before it starts");
		expect(screen.text).toContain("Server: 203.0.113.7:27015");
		expect(screen.text).toContain("Bring friends and snacks.");
		expect(ids(screen.rows)).toEqual(["rsvp:yes", "rsvp:maybe", "rsvp:no"]);
	});

	test("without sign-up there is nothing to pick", async () => {
		const id = await seedEvent({ canRegister: false });
		const screen = await screenOf(`e:${id}`);
		expect(screen.rows).toEqual([]);
		expect(screen.text).toContain("No sign-up needed.");
		expect(await codeOf(await pick(`e:${id}`, "rsvp:yes"))).toBe(
			"409 REGISTRATION_CLOSED"
		);
	});

	test("an unknown page is not there", async () => {
		const pages = ["e:000000000000000000000000", "e:nope", "s:1", "other"];
		const answers = await Promise.all(pages.map((page) => readPage(page)));
		expect(answers.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
	});
});

describe("the sign-up", () => {
	test("answer, change it and take it back", async () => {
		const id = await seedEvent();
		const page = `e:${id}`;

		const going = await picked(page, "rsvp:yes");
		expect(going.message).toStartWith("Trade night: You are going.");
		expect(going.screen.text).toContain("You are going.");
		expect(ids(going.screen.rows)).toEqual([
			"rsvp:maybe",
			"rsvp:no",
			"rsvp:none",
		]);
		expect(await countsOf(id)).toMatchObject({ maybe: 0, no: 0, yes: 1 });

		await picked(page, "rsvp:maybe");
		expect(await countsOf(id)).toMatchObject({ maybe: 1, no: 0, yes: 0 });

		const no = await picked(page, "rsvp:no");
		expect(no.message).toBe("Trade night: You can not go.");
		expect(await countsOf(id)).toMatchObject({ maybe: 0, no: 1, yes: 0 });

		const none = await picked(page, "rsvp:none");
		expect(ids(none.screen.rows)).toEqual([
			"rsvp:yes",
			"rsvp:maybe",
			"rsvp:no",
		]);
		expect(await countsOf(id)).toMatchObject({ maybe: 0, no: 0, yes: 0 });
		expect(await EventRegistrationModel.countDocuments({ eventId: id })).toBe(
			0
		);
	});

	test("the same answer twice counts once, with the same key and with another", async () => {
		const id = await seedEvent();
		const key = crypto.randomUUID();
		const first = await pick(`e:${id}`, "rsvp:yes", key);
		const again = await pick(`e:${id}`, "rsvp:yes", key);
		expect(await again.json()).toEqual(await first.json());
		await picked(`e:${id}`, "rsvp:yes");
		expect(await countsOf(id)).toMatchObject({ yes: 1 });
		expect(await EventRegistrationModel.countDocuments({ eventId: id })).toBe(
			1
		);
	});

	test("an answer from the website shows in game", async () => {
		// Not at the top: it reads the server's settings, which the setup makes.
		const { setRsvp } = await import("../../events/rsvp");
		const id = await seedEvent();
		await setRsvp(
			{ role: "user", steamId: A, userId: await userIdOfA() },
			id,
			"maybe"
		);
		expect((await screenOf(`e:${id}`)).text).toContain("You are interested.");
	});

	test("not for an event that is over or hidden, nor with an action of its own", async () => {
		const over = await seedEvent({
			endAt: inMs(-HOUR),
			startAt: inMs(-2 * HOUR),
		});
		const screen = await screenOf(`e:${over}`);
		expect(screen.text).toStartWith("This event is over.");
		expect(screen.rows).toEqual([]);
		expect(await codeOf(await pick(`e:${over}`, "rsvp:yes"))).toBe(
			"409 REGISTRATION_CLOSED"
		);
		const pending = await seedEvent({ pending: true });
		expect(await codeOf(await pick(`e:${pending}`, "rsvp:yes"))).toBe(
			"404 NOT_FOUND"
		);
		const open = await seedEvent();
		expect(await codeOf(await pick(`e:${open}`, "rsvp:all"))).toBe(
			"404 NOT_FOUND"
		);
		expect(await codeOf(await pick("", "rsvp:yes"))).toBe("404 NOT_FOUND");
		expect(await EventRegistrationModel.countDocuments({})).toBe(0);
	});

	test("shares the website's limit of 30 a minute", async () => {
		const id = await seedEvent();
		await RateLimitModel.create({
			count: 30,
			key: `events.rsvp:u:${await userIdOfA()}`,
			resetAt: inMs(MINUTE),
		});
		expect(await codeOf(await pick(`e:${id}`, "rsvp:yes"))).toBe(
			"429 RATE_LIMITED"
		);
		expect(await countsOf(id)).toMatchObject({ yes: 0 });
	});

	test("not for a player who is elsewhere or a banned account", async () => {
		const id = await seedEvent();
		const page = `e:${id}`;
		const elsewhere = await createSimServer(app);
		elsewhere.connect(B);
		await elsewhere.flush();
		expect((await readPage("", A, elsewhere)).status).toBe(403);
		expect((await readPage("", B)).status).toBe(403);
		const key = crypto.randomUUID();
		expect((await pick(page, "rsvp:yes", key, A, elsewhere)).status).toBe(403);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick(page, "rsvp:yes"))).toBe("403 FORBIDDEN");
		expect(await countsOf(id)).toMatchObject({ yes: 0 });
	});
});

describe("seasonal events", () => {
	async function seedSeasonal(more: Record<string, unknown> = {}) {
		const event = await SeasonalEventModel.create({
			endsAt: inMs(10 * DAY),
			kind: "smissmas",
			links: [
				{ href: "/advent", label: "Advent" },
				{ href: "https://example.com/", label: "Elsewhere" },
			],
			published: true,
			rewards: ["A hat", "Gems"],
			startsAt: inMs(-DAY),
			summary: "Snow on every map.",
			title: "Smissmas",
			...more,
		});
		return String(event._id);
	}

	test("published ones are listed, with their text, rewards and pages", async () => {
		const id = await seedSeasonal();
		await seedSeasonal({ published: false, title: "Draft" });
		await seedSeasonal({ endsAt: inMs(-HOUR), title: "Past" });
		const { rows } = await screenOf();
		expect(ids(rows)).toEqual([`s:${id}`]);
		expect(rows[0]?.text).toStartWith("Smissmas (until ");

		const page = await screenOf(`s:${id}`);
		expect(page.text).toContain("Snow on every map.");
		expect(page.text).toContain("Rewards: A hat, Gems");
		expect(page.rows).toMatchObject([
			{ id: "/advent", kind: "site", text: "Advent (website)" },
		]);
	});

	test("a draft has no page", async () => {
		const id = await seedSeasonal({ published: false });
		expect((await readPage(`s:${id}`)).status).toBe(404);
	});
});

describe("announcements", () => {
	test("the newest first, and drafts nowhere", async () => {
		const [older, newer, draft] = await CalendarPostModel.insertMany([
			{ content: "Old", publishedAt: inMs(-2 * DAY), title: "Older" },
			{ content: "# Hi\n\n**All**", publishedAt: inMs(-DAY), title: "Newer" },
			{ content: "No", title: "Draft", visible: false },
		]);
		expect((await screenOf()).rows).toMatchObject([
			{ id: "news", kind: "page", text: "Announcements" },
		]);

		const news = await screenOf("news");
		expect(news.site).toBe("/calendar");
		expect(ids(news.rows)).toEqual([`n:${newer?._id}`, `n:${older?._id}`]);

		const post = await screenOf(`n:${newer?._id}`);
		expect(post).toMatchObject({
			site: `/calendar/${newer?._id}`,
			title: "Calendar -> Newer",
		});
		expect(post.text).toContain("Hi All");
		expect((await readPage(`n:${draft?._id}`)).status).toBe(404);
	});
});
