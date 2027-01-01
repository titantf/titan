// Guild-only events (issue #6338) through the API: who can plan, find, open and
// answer one, also in the game's menu, who is reminded of it, and what becomes
// of it when a player leaves or the guild is disbanded, also at the same moment.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	type EventDetail,
	type EventForEdit,
	type EventItem,
	GUILD_EVENTS_MAX,
} from "@hype/contracts/events";

import {
	call,
	callApi,
	clearCache,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const {
	EventModel,
	EventRegistrationModel,
	GuildMemberModel,
	mongoose,
	NotificationModel,
	WITH_GUILD_ONLY,
} = db;
const { announceNewEvent } = await import("../../services/events/reports");
const { calendarMenu } = await import(
	"../../services/game/player-menus/calendar"
);
const { runEventReminders } = await import("../../services/push/alerts");

registerGuildTestDb();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TITLE = "Xylophone scrim";
const oid = (id: string) => new mongoose.Types.ObjectId(id);

type Crew = Awaited<ReturnType<typeof crew>>;
let guild: Crew["guild"];
let member: TestUser;
let officer: TestUser;
let owner: TestUser;
let outsider: TestUser;
let mod: TestUser;

beforeAll(async () => {
	outsider = await makeUser();
	mod = await makeUser({ role: "mod" });
}, 60_000);

beforeEach(async () => {
	await EventModel.deleteMany({});
	({ guild, member, officer, owner } = await crew());
	clearCache();
}, 60_000);

const events = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) => callApi(method, `/api/events${path}`, user, { body });

const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const form = (more: Record<string, unknown> = {}) => ({
	canRegister: true,
	description: "Bring your **best** hat.",
	endAt: at(4 * HOUR),
	guildOnly: true,
	startAt: at(2 * HOUR),
	title: TITLE,
	...more,
});

async function made(
	from: TestUser = officer,
	more: Record<string, unknown> = {}
): Promise<string> {
	const res = await events("POST", "", from, form(more));
	expect(res.status).toBe(201);
	const { id, pending } = (await res.json()) as {
		id: string;
		pending: boolean;
	};
	expect(pending).toBe(false);
	return id;
}

const stored = (id: string) =>
	EventModel.findById(id, null, WITH_GUILD_ONLY).orFail().lean();

const detailOf = async (user: TestUser | null, id: string) => {
	const res = await events("GET", `/${id}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as EventDetail;
};

const answer = (user: TestUser | null, id: string, response: string | null) =>
	events("PUT", `/${id}/rsvp`, user, { response });

async function going(user: TestUser, id: string) {
	expect((await answer(user, id, "yes")).status).toBe(200);
}

const RANGE = () =>
	`/range?from=${encodeURIComponent(at(-HOUR))}&to=${encodeURIComponent(at(48 * HOUR))}`;

async function listed(
	user: TestUser | null,
	id: string,
	filter = "all"
): Promise<EventItem | undefined> {
	const res = await events("GET", `${RANGE()}&filter=${filter}`, user);
	expect(res.status).toBe(200);
	const { items } = (await res.json()) as { items: EventItem[] };
	return items.find((item) => item.id === id);
}

const leave = (user: TestUser) => call("POST", `/${guild.tag}/leave`, user);
const kick = (user: TestUser) =>
	call("DELETE", `/${guild.tag}/members/${user.id}`, owner);
const disband = () => call("DELETE", `/${guild.tag}`, owner);

const remindersOf = (user: TestUser) =>
	NotificationModel.countDocuments({
		recipientId: oid(user.id),
		type: "event.starting_soon",
	});

/** The reminders of an event that starts in 20 minutes. */
const remind = () => runEventReminders();
const SOON = { endAt: at(2 * HOUR), startAt: at(20 * MINUTE) };

const inGame = (user: TestUser) => ({
	actor: { id: user.id, role: "user", steamId: user.steamId },
	steamId: user.steamId,
	userId: oid(user.id),
});

describe("planning", () => {
	test("officers and the Guildmaster can, without review or fee", async () => {
		for (const from of [officer, owner]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after another names the one that fails
			const id = await made(from);
			expect(await stored(id)).toMatchObject({
				deleted: false,
				feeGems: 0,
				guildOnly: true,
				pending: false,
			});
		}
	});

	test("a member and a player without a guild cannot", async () => {
		for (const from of [member, outsider, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: as above
			const res = await events("POST", "", from, form());
			expect(res.status).toBe(403);
		}
		expect(
			await EventModel.countDocuments({ title: TITLE }).setOptions(
				WITH_GUILD_ONLY
			)
		).toBe(0);
	});

	test("what would reach outside the guild is left out", async () => {
		const id = await made(officer, {
			boosts: [{ icon: "", iconBg: "", text: "10X Experience Points" }],
			coHostIds: [outsider.id],
			repeatEnd: at(48 * HOUR),
			repeatInterval: "day",
			system: true,
			tags: ["raid", "scrim"],
		});
		const event = await stored(id);
		expect(event.tags).toEqual(["scrim"]);
		expect(event.coHostIds).toHaveLength(0);
		expect(event.repeatInterval).toBe("none");
		expect(String(event.hostId)).toBe(officer.id);
		expect((await detailOf(member, id)).boosts).toHaveLength(0);
	});

	test("any officer changes it; who it is for stays", async () => {
		const id = await made(owner);
		const edit = await events("GET", `/${id}/edit`, officer);
		expect((await edit.json()) as EventForEdit).toMatchObject({
			guildOnly: true,
			title: TITLE,
		});
		const saved = await events(
			"PATCH",
			`/${id}`,
			officer,
			form({ guildOnly: false, title: "Moved scrim" })
		);
		expect(saved.status).toBe(200);
		expect(await stored(id)).toMatchObject({
			guildOnly: true,
			pending: false,
			title: "Moved scrim",
		});
		for (const [user, status] of [
			[member, 403],
			[outsider, 404],
			[mod, 403],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: as above
			const read = await events("GET", `/${id}/edit`, user);
			const write = await events("PATCH", `/${id}`, user, form());
			expect([read.status, write.status]).toEqual([
				status,
				user === mod ? 403 : status,
			]);
		}
	});

	test("officers cancel it, staff only with a reason", async () => {
		const id = await made(owner);
		const other = await made(owner);
		const remove = (user: TestUser, target: string, reason = "") =>
			events("POST", `/${target}/delete`, user, { reason });
		expect((await remove(member, id)).status).toBe(403);
		expect((await remove(outsider, id)).status).toBe(404);
		expect((await remove(officer, id)).status).toBe(200);
		expect((await remove(officer, id)).status).toBe(409);
		expect((await events("GET", `/${id}`, member)).status).toBe(404);
		expect((await detailOf(officer, id)).event.deleted).toBe(true);
		expect((await answer(member, id, "yes")).status).toBe(409);
		expect((await remove(mod, other)).status).toBe(400);
		expect((await remove(mod, other, "Against the rules")).status).toBe(200);
		expect((await detailOf(owner, other)).event.remarks).toBe(
			"Against the rules"
		);
	});

	test("a guild has a limit of coming events, also for an old one and two at once", async () => {
		const { guildId } = await GuildMemberModel.findOne({
			userId: owner.id,
		}).orFail();
		const row = (end: number) => ({
			endAt: at(end),
			guildId,
			guildOnly: true,
			startAt: at(end - HOUR),
			title: TITLE,
		});
		const old = await EventModel.create(row(-HOUR));
		const [coming] = await EventModel.insertMany(
			Array.from({ length: GUILD_EVENTS_MAX - 1 }, () => row(3 * HOUR))
		);
		const both = await Promise.all(
			[owner, officer].map((user) => events("POST", "", user, form()))
		);
		expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
		const edit = async (id: unknown, more = {}) =>
			(await events("PATCH", `/${id}`, owner, form(more))).status;
		expect(await edit(old._id)).toBe(409);
		expect(await edit(coming?._id)).toBe(200);
		const past = { endAt: at(-HOUR), startAt: at(-2 * HOUR) };
		expect(await edit(old._id, past)).toBe(200);
	});

	test("an all-day event counts for the limit until its day is over", async () => {
		const plan = async () => (await events("POST", "", owner, form())).status;
		const allDay = (day: string) =>
			EventModel.insertMany(
				Array.from({ length: GUILD_EVENTS_MAX - 1 }, () => ({
					endAt: day,
					guildId: guild.id,
					guildOnly: true,
					startAt: day,
					title: TITLE,
				}))
			);
		await allDay(at(-25 * HOUR));
		expect(await plan()).toBe(201);
		await allDay(at(-HOUR));
		expect(await plan()).toBe(409);
	});
});

describe("who meets it", () => {
	test("members find it with the mark of their guild, and answer", async () => {
		const id = await made();
		for (const filter of ["all", "guild"]) {
			// biome-ignore lint/performance/noAwaitInLoops: as above
			expect((await listed(member, id, filter))?.guild?.tag).toBe(guild.tag);
		}
		await going(member, id);
		expect((await listed(member, id, "going"))?.myRsvp).toBe("yes");
		const detail = await detailOf(member, id);
		expect(detail.event).toMatchObject({
			canRegister: true,
			counts: { yes: 1 },
			guild: { tag: guild.tag },
		});
		expect(detail.permissions).toEqual({
			canEdit: false,
			canModerate: false,
			isHost: false,
		});
		expect((await detailOf(owner, id)).permissions.canEdit).toBe(true);
		const joined = await events("GET", "/participated", member);
		expect(await joined.text()).toContain(id);
	});

	/** Everyone who must not know that it exists. */
	const STRANGERS = {
		"a member who left": () => member,
		"a player outside the guild": () => outsider,
		"a visitor": () => null,
		"the host after they were removed": () => officer,
	};

	for (const [who, find] of Object.entries(STRANGERS)) {
		test(`${who} finds, opens and answers nothing`, async () => {
			const id = await made(officer, SOON);
			await going(member, id);
			expect((await leave(member)).status).toBe(200);
			expect((await kick(officer)).status).toBe(200);
			const user = find();
			clearCache();
			const lists = [
				"/api/events",
				`/api/events${RANGE()}&filter=all`,
				`/api/events${RANGE()}&filter=guild`,
				"/api/search?q=Xylophone",
				...(user
					? [
							"/api/events/mine",
							"/api/events/participated",
							`/api/events${RANGE()}&filter=going`,
						]
					: []),
			];
			for (const path of lists) {
				// biome-ignore lint/performance/noAwaitInLoops: one list after another names the one that leaks
				const res = await callApi("GET", path, user, {});
				const text = await res.text();
				expect([path, text.includes(id)]).toEqual([path, false]);
			}
			for (const path of [
				`/api/events/${id}`,
				`/api/social/pages/event/${id}/comments`,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: as above
				const res = await callApi("GET", path, user, {});
				expect([path, res.status]).toEqual([path, 404]);
			}
			expect((await answer(user, id, "yes")).status).toBe(user ? 404 : 401);
			const view = await events("POST", `/${id}/view`, user);
			expect(await view.json()).toEqual({ counted: false });
		});
	}

	test("the discussion is for members; staff read it only", async () => {
		const id = await made();
		const path = `/api/social/pages/event/${id}/comments`;
		const write = (user: TestUser) =>
			callApi("POST", path, user, { body: { content: "Count me in" } });
		expect((await write(member)).status).toBeLessThan(300);
		expect((await write(outsider)).status).toBe(404);
		expect((await write(mod)).status).toBeGreaterThanOrEqual(400);
		const read = await callApi("GET", path, mod, {});
		expect(await read.text()).toContain("Count me in");
	});

	test("staff open it by its address, and cannot answer", async () => {
		const id = await made();
		expect(await listed(mod, id)).toBeUndefined();
		const detail = await detailOf(mod, id);
		expect(detail.event.canRegister).toBe(false);
		expect(detail.permissions).toEqual({
			canEdit: false,
			canModerate: true,
			isHost: false,
		});
		expect((await answer(mod, id, "yes")).status).toBe(404);
		expect((await events("POST", `/${id}/approve`, mod)).status).toBe(404);
	});

	test("it is no news in Discord", async () => {
		const id = await made();
		const posts: unknown[] = [];
		const told = await announceNewEvent(id, new Date(), (...post) => {
			posts.push(post);
			return Promise.resolve(null as never);
		});
		expect(told).toBe(false);
		expect(posts).toHaveLength(0);
	});

	test("in the game's calendar only its members see it", async () => {
		const id = await made();
		const mine = await calendarMenu.screen(inGame(member), "");
		const row = mine.rows.find((one) => one.id === `e:${id}`);
		expect(row?.text).toStartWith("Guild: ");
		const theirs = await calendarMenu.screen(inGame(outsider), "");
		expect(theirs.rows.map((one) => one.id)).not.toContain(`e:${id}`);
		await expect(
			calendarMenu.screen(inGame(outsider), `e:${id}`)
		).rejects.toMatchObject({ status: 404 });
		await expect(
			calendarMenu.act?.(inGame(outsider), {
				action: "rsvp:yes",
				page: `e:${id}`,
				text: "",
			})
		).rejects.toMatchObject({ status: 404 });
	});
});

describe("reminders, leaving and disbanding", () => {
	test("members who are going or interested are reminded once", async () => {
		const id = await made(officer, SOON);
		await going(member, id);
		expect((await answer(owner, id, "maybe")).status).toBe(200);
		expect((await answer(officer, id, "no")).status).toBe(200);
		await remind();
		await remind();
		expect(
			await Promise.all([member, owner, officer].map(remindersOf))
		).toEqual([1, 1, 0]);
	});

	test("whoever left loses their answer and is not reminded", async () => {
		const id = await made(officer, SOON);
		await going(member, id);
		await going(owner, id);
		expect((await leave(member)).status).toBe(200);
		expect((await stored(id)).rsvpCounts.yes).toBe(1);
		await remind();
		expect(await remindersOf(member)).toBe(0);
		expect(await remindersOf(owner)).toBe(1);
	});

	test("leaving takes back a reminder they already have", async () => {
		const id = await made(officer, SOON);
		await going(member, id);
		await remind();
		expect(await remindersOf(member)).toBe(1);
		expect((await leave(member)).status).toBe(200);
		expect(await remindersOf(member)).toBe(0);
	});

	test("leaving and the reminder at the same moment: never both", async () => {
		const id = await made(officer, SOON);
		await going(member, id);
		const [left] = await Promise.all([leave(member), remind()]);
		expect(left.status).toBe(200);
		expect(await remindersOf(member)).toBe(0);
		expect((await stored(id)).rsvpCounts.yes).toBe(0);
	});

	test("answering and leaving at the same moment: no answer stays", async () => {
		const id = await made();
		const [left] = await Promise.all([
			leave(member),
			answer(member, id, "yes"),
		]);
		expect(left.status).toBe(200);
		expect(
			await EventRegistrationModel.countDocuments({ eventId: oid(id) })
		).toBe(0);
		expect((await stored(id)).rsvpCounts.yes).toBe(0);
	});

	test("the guild is disbanded: its coming events are cancelled", async () => {
		const id = await made(officer, SOON);
		await going(member, id);
		expect((await disband()).status).toBeLessThan(300);
		expect((await stored(id)).deleted).toBe(true);
		await remind();
		expect(await remindersOf(member)).toBe(0);
		expect((await events("GET", `/${id}`, member)).status).toBe(404);
	});

	test("planning and disbanding at the same moment: none outlives it", async () => {
		await Promise.all([events("POST", "", officer, form()), disband()]);
		expect(
			await EventModel.countDocuments({
				deleted: false,
				title: TITLE,
			}).setOptions(WITH_GUILD_ONLY)
		).toBe(0);
	});
});
