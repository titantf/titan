// Guild-only giveaways (#6337) through the API and the game's menu: who can
// host, find and enter one, and where its items go, also in a race.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { GiveawayDetail, GiveawayRow } from "@hype/contracts/casino";
import { NEW_MEMBER_WAIT_MS } from "@hype/contracts/guilds-rules";

import {
	call,
	callApi,
	clearCache,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	FoundEntryModel,
	GiveawayEntryModel,
	GiveawayModel,
	GuildMemberModel,
	ItemDropModel,
	mongoose,
	NotificationModel,
	PostModel,
	UserModel,
	WITH_GUILD_ONLY,
} = db;
const { drawExpiredGiveaways } = await import("../services/casino/giveaway");
const { heldRowsOf, inventoryOf, makeStakeItems } = await import(
	"../services/casino/test-helpers"
);
const { giveawaysMenu } = await import(
	"../services/game/player-menus/giveaways"
);

registerGuildTestDb();

const HOUR = 3_600_000;
const TITLE = "Xylophone hats";
const oid = (id: string) => new mongoose.Types.ObjectId(id);

type Crew = Awaited<ReturnType<typeof crew>>;
let guild: Crew["guild"];
let host: TestUser;
let member: TestUser;
let officer: TestUser;
let owner: TestUser;
let outsider: TestUser;

/** In the guild for `ms`; new members wait a day before they can enter. */
const joinedAgo = (user: TestUser, ms: number) =>
	GuildMemberModel.updateOne(
		{ userId: user.id },
		{ $set: { joinedAt: new Date(Date.now() - ms) } }
	);

/** Signed in with Steam, a month ago: old enough to give items away. */
const settle = ({ id, steamId }: TestUser) =>
	UserModel.collection.updateOne(
		{ _id: oid(id) },
		{ $set: { createdAt: new Date(Date.now() - 30 * 24 * HOUR), steamId } }
	);

async function player(): Promise<TestUser> {
	const user = await makeUser();
	await settle(user);
	return user;
}

async function joinGuild(user: TestUser, ms = 2 * NEW_MEMBER_WAIT_MS) {
	expect((await call("POST", `/${guild.tag}/join`, user)).status).toBe(200);
	await joinedAgo(user, ms);
}

beforeAll(async () => {
	outsider = await player();
}, 60_000);

beforeEach(async () => {
	({ guild, member, officer, owner } = await crew());
	host = await player();
	await joinGuild(host);
	await Promise.all(
		[member, officer, owner].map((user) =>
			Promise.all([settle(user), joinedAgo(user, 2 * NEW_MEMBER_WAIT_MS)])
		)
	);
	clearCache();
}, 60_000);

const casino = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) => callApi(method, `/api/casino/giveaways${path}`, user, { body });

const itemsOf = async (user: TestUser) => (await inventoryOf(user.id)).length;

const stake = ({ id, steamId }: TestUser) =>
	makeStakeItems({ steamId, userId: oid(id) }, [500, 750]);

type Made = Pick<GiveawayRow, "id" | "number">;

async function start(
	from: TestUser,
	more: Record<string, unknown> = {}
): Promise<Response> {
	return await casino("POST", "", from, {
		durationSec: 86_400,
		guildOnly: true,
		itemIds: more.itemIds ?? (await stake(from)),
		maxEntries: 0,
		message: "",
		title: TITLE,
		...more,
	});
}

async function made(
	from: TestUser = host,
	more: Record<string, unknown> = {}
): Promise<Made> {
	const res = await start(from, more);
	expect(res.status).toBeLessThan(300);
	return (await res.json()) as Made;
}

const enter = (user: TestUser | null, { id }: Made) =>
	casino("POST", `/${id}/join`, user, {});

async function entered(user: TestUser, g: Made) {
	expect((await enter(user, g)).status).toBe(200);
}

const stored = (g: Made) =>
	GiveawayModel.findById(g.id, null, WITH_GUILD_ONLY).orFail().lean();

/** Its time is over: the next run of the draw job takes it. */
const expire = (g: Made) =>
	GiveawayModel.updateOne(
		{ _id: g.id },
		{ $set: { endsAt: new Date(Date.now() - 1000) } }
	);

async function draw(g: Made) {
	await expire(g);
	await drawExpiredGiveaways();
	clearCache();
	return await stored(g);
}

const detailOf = async (user: TestUser, g: Made) => {
	const res = await casino("GET", `/${g.number}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as GiveawayDetail;
};

async function listed(user: TestUser | null, g: Made, path = "") {
	const res = await casino("GET", path, user);
	expect(res.status).toBe(200);
	const { items } = (await res.json()) as { items: GiveawayRow[] };
	return items.find(({ id }) => id === g.id);
}

const leave = (user: TestUser) => call("POST", `/${guild.tag}/leave`, user);
const kick = (user: TestUser) =>
	call("DELETE", `/${guild.tag}/members/${user.id}`, owner);
const disband = () => call("DELETE", `/${guild.tag}`, owner);

const noticesOf = (user: TestUser, type: string) =>
	NotificationModel.countDocuments({ recipientId: oid(user.id), type });

const inGame = (user: TestUser) => ({
	actor: { id: user.id, role: "user", steamId: user.steamId },
	steamId: user.steamId,
	userId: oid(user.id),
});

/** Held by nothing any more, and `total` copies with these players together. */
async function expectItems(g: Made, players: TestUser[], total = 2) {
	expect(await heldRowsOf(g.id)).toHaveLength(0);
	const counts = await Promise.all(players.map(itemsOf));
	expect(counts.reduce((sum, count) => sum + count, 0)).toBe(total);
}

describe("hosting", () => {
	test("any member can; it stays off the public feed", async () => {
		const g = await made();
		expect(await stored(g)).toMatchObject({ guildOnly: true });
		expect(await heldRowsOf(g.id)).toHaveLength(2);
		const row = await listed(member, g);
		expect(row).toMatchObject({ guild: { tag: guild.tag }, title: TITLE });
		expect(row?.canEnterAt).toBeUndefined();
		const post = await PostModel.findOne(
			{ refId: g.id },
			null,
			WITH_GUILD_ONLY
		).lean();
		expect(post).toMatchObject({ guildOnly: true, kind: "giveaway" });
		const feed = await callApi("GET", "/api/social/feed?limit=50", outsider);
		expect(await feed.text()).not.toContain(TITLE);
	});

	test("a player without a guild cannot, and keeps the items", async () => {
		const loner = await player();
		const res = await start(loner);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("NO_GUILD");
		expect(await itemsOf(loner)).toBe(2);
	});

	test("without the choice it is for everyone, as before", async () => {
		const g = await made(host, { guildOnly: undefined });
		expect(await listed(outsider, g)).toBeDefined();
		expect((await listed(null, g))?.guild).toBeUndefined();
		await entered(outsider, g);
		expect(String((await draw(g)).winnerId)).toBe(outsider.id);
	});

	test("the members hear of it once, unless they turned that off", async () => {
		await joinedAgo(officer, 0);
		const off = await callApi(
			"PATCH",
			"/api/core/settings/notifications",
			member,
			{ body: { guildGiveaways: false } }
		);
		expect(off.status).toBe(200);
		// It ends before the new officer has been in the guild for a day.
		await made(host, { durationSec: 3600 });
		expect(await noticesOf(owner, "guild.giveaway")).toBe(1);
		expect(await noticesOf(member, "guild.giveaway")).toBe(0);
		// The host knows, and whoever joined just now cannot enter this one.
		expect(await noticesOf(host, "guild.giveaway")).toBe(0);
		expect(await noticesOf(officer, "guild.giveaway")).toBe(0);
		expect(await noticesOf(outsider, "guild.giveaway")).toBe(0);
	});
});

describe("who meets it", () => {
	/** Everyone who must not know that it exists. */
	const STRANGERS = {
		"a member who left": () => member,
		"a member who was removed": () => officer,
		"a player outside the guild": () => outsider,
		"a visitor": () => null,
	};

	for (const [who, find] of Object.entries(STRANGERS)) {
		test(`${who} finds, opens and enters nothing`, async () => {
			const g = await made();
			expect((await leave(member)).status).toBe(200);
			expect((await kick(officer)).status).toBe(200);
			const user = find();
			clearCache();
			for (const path of [
				"",
				`?after=${g.number - 1}`,
				"/ended",
				`/status?ids=${g.id}`,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one list after another names the one that leaks
				const res = await casino("GET", path, user);
				const text = await res.text();
				expect([path, res.status, text.includes(g.id)]).toEqual([
					path,
					200,
					false,
				]);
			}
			for (const path of [`/${g.id}`, `/${g.number}`, `/${g.id}/entries`]) {
				// biome-ignore lint/performance/noAwaitInLoops: as above
				const res = await casino("GET", path, user);
				expect([path, res.status]).toEqual([path, 404]);
			}
			expect((await enter(user, g)).status).toBe(user ? 404 : 401);
			await draw(g);
			expect(await listed(user, g, "/ended")).toBeUndefined();
			expect((await casino("GET", `/${g.id}`, user)).status).toBe(404);
		});
	}

	test("nobody outside meets it in the in-game menu", async () => {
		const g = await made();
		const mine = await giveawaysMenu.screen(inGame(member), "");
		const row = mine.rows.find(({ id }) => id === `g:${g.id}`);
		expect(row?.text).toStartWith("Guild: ");
		const page = await giveawaysMenu.screen(inGame(member), `g:${g.id}`);
		expect(page.rows.map(({ id }) => id)).toContain(`join:${g.id}`);

		const theirs = await giveawaysMenu.screen(inGame(outsider), "");
		expect(theirs.rows.map(({ id }) => id)).not.toContain(`g:${g.id}`);
		for (const kind of ["g", "i", "m"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one page after another names the one that leaks
			await expect(
				giveawaysMenu.screen(inGame(outsider), `${kind}:${g.id}`)
			).rejects.toMatchObject({ status: 404 });
		}
		await expect(
			giveawaysMenu.act?.(inGame(outsider), {
				action: `join:${g.id}`,
				page: "",
				text: "",
			})
		).rejects.toMatchObject({ status: 404 });
		expect(await GiveawayEntryModel.countDocuments({ giveawayId: g.id })).toBe(
			0
		);
	});

	test("staff open it by its address, and cannot enter", async () => {
		const g = await made();
		const mod = await makeUser({ role: "mod" });
		expect(await listed(mod, g)).toBeUndefined();
		expect(await detailOf(mod, g)).toMatchObject({ readOnly: true });
		expect((await enter(mod, g)).status).toBe(404);
	});

	test("the log names the start and the winner, to members only", async () => {
		const g = await made();
		await entered(member, g);
		await draw(g);
		const read = async (user: TestUser) =>
			await (await call("GET", `/${guild.tag}/activity`, user)).text();
		const log = await read(owner);
		expect(log).toContain('"giveaway"');
		expect(log).toContain('"giveaway_won"');
		expect(log).toContain(TITLE);
		expect(await read(outsider)).not.toContain(TITLE);
	});
});

describe("entering", () => {
	test("a member enters and the winner gets the items, off the Drops feed", async () => {
		const g = await made();
		await entered(member, g);
		expect((await detailOf(member, g)).entered).toBe(true);
		expect(await errorCode(await enter(host, g))).toBe("OWN");
		const ended = await draw(g);
		expect(String(ended.winnerId)).toBe(member.id);
		expect(await itemsOf(member)).toBe(2);
		expect(await FoundEntryModel.countDocuments({ userId: member.id })).toBe(2);
		await expectItems(g, [host, member]);
		expect(await ItemDropModel.countDocuments({ userId: member.id })).toBe(0);
	});

	test("a member of less than 24 hours waits, and is told until when", async () => {
		const g = await made();
		await joinedAgo(member, 20 * HOUR);
		const { canEnterAt } = await detailOf(member, g);
		const wait = Date.parse(canEnterAt ?? "") - Date.now();
		expect(wait).toBeGreaterThan(3.9 * HOUR);
		expect(wait).toBeLessThanOrEqual(4 * HOUR);
		expect((await listed(member, g))?.canEnterAt).toBeDefined();
		const refused = await enter(member, g);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("GUILD_WAIT");
		await joinedAgo(member, 25 * HOUR);
		await entered(member, g);
	});

	test("a guild-only giveaway of another guild stays closed", async () => {
		const g = await made();
		const other = await crew();
		await joinedAgo(other.member, 2 * NEW_MEMBER_WAIT_MS);
		expect(await listed(other.member, g)).toBeUndefined();
		expect((await enter(other.member, g)).status).toBe(404);
	});
});

describe("leaving before the draw", () => {
	test("whoever left or was removed is out of it, for good", async () => {
		const g = await made();
		await entered(member, g);
		await entered(officer, g);
		await entered(owner, g);
		expect((await leave(member)).status).toBe(200);
		expect((await kick(officer)).status).toBe(200);
		expect((await stored(g)).entryCount).toBe(1);
		expect(await noticesOf(member, "guild.giveaway")).toBe(0);
		// Back in the guild, they are new: the old entry does not come back.
		await joinGuild(member, 0);
		expect((await detailOf(member, g)).entered).toBe(false);
		expect(String((await draw(g)).winnerId)).toBe(owner.id);
		await expectItems(g, [host, member, officer, owner]);
	});

	test("nobody left: the host gets the items back", async () => {
		const g = await made();
		await entered(member, g);
		expect((await leave(member)).status).toBe(200);
		expect(await draw(g)).toMatchObject({ returnedToHost: true });
		expect(await itemsOf(host)).toBe(2);
		await expectItems(g, [host, member]);
	});

	test("an entry that outlived its member does not win", async () => {
		const g = await made();
		await entered(member, g);
		await GuildMemberModel.deleteOne({ userId: member.id });
		expect(await draw(g)).toMatchObject({ returnedToHost: true });
		await expectItems(g, [host, member]);
		expect(await itemsOf(host)).toBe(2);
	});

	test("the host left: it goes on without them", async () => {
		const g = await made();
		expect((await leave(host)).status).toBe(200);
		expect((await casino("GET", `/${g.id}`, host)).status).toBe(404);
		await entered(member, g);
		expect(String((await draw(g)).winnerId)).toBe(member.id);
		await expectItems(g, [host, member]);
	});

	test("the guild is disbanded: no draw, the host gets the items back", async () => {
		const g = await made();
		await entered(member, g);
		expect((await disband()).status).toBeLessThan(300);
		expect(await stored(g)).toMatchObject({
			returnedToHost: true,
			status: "ended",
		});
		expect(await itemsOf(host)).toBe(2);
		expect(await noticesOf(host, "casino.giveaway.returned")).toBe(1);
		expect(await noticesOf(member, "guild.giveaway")).toBe(0);
		await drawExpiredGiveaways();
		await expectItems(g, [host, member]);
	});
});

describe("at the same moment", () => {
	const ROUNDS = 4;

	/** A fresh giveaway with one entrant, whose time is over. */
	async function due() {
		const g = await made();
		await entered(member, g);
		await expire(g);
		return g;
	}

	test("leaving and the draw: the items go to one of the two", async () => {
		for (let i = 0; i < ROUNDS; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each round is its own race
			const g = await due();
			const had = (await itemsOf(host)) + (await itemsOf(member));
			const [left] = await Promise.all([leave(member), drawExpiredGiveaways()]);
			expect(left.status).toBe(200);
			await drawExpiredGiveaways();
			const ended = await stored(g);
			expect(ended.status).toBe("ended");
			expect(ended.returnedToHost ?? false).toBe(
				String(ended.winnerId) === host.id
			);
			await expectItems(g, [host, member], had + 2);
			await joinGuild(member);
		}
	}, 60_000);

	test("disbanding and the draw: drawn or returned, once", async () => {
		const g = await due();
		const [gone] = await Promise.all([disband(), drawExpiredGiveaways()]);
		expect(gone.status).toBeLessThan(300);
		await drawExpiredGiveaways();
		expect((await stored(g)).status).toBe("ended");
		await expectItems(g, [host, member]);
		const told =
			(await noticesOf(host, "casino.giveaway.returned")) +
			(await noticesOf(member, "casino.giveaway.won"));
		expect(told).toBe(1);
	});

	test("entering and leaving: no entry outlives the member", async () => {
		const g = await made();
		await Promise.all([enter(member, g), leave(member)]);
		const entries = await GiveawayEntryModel.countDocuments({
			giveawayId: g.id,
			userId: member.id,
		});
		expect(entries).toBe(0);
		expect((await stored(g)).entryCount).toBe(0);
	});

	test("starting one and disbanding: it never outlives the guild", async () => {
		const itemIds = await stake(host);
		const [res] = await Promise.all([start(host, { itemIds }), disband()]);
		const running = await GiveawayModel.countDocuments({
			guildId: oid(guild.id),
			status: "active",
		}).setOptions(WITH_GUILD_ONLY);
		expect(res.status).toBeLessThan(500);
		expect(running).toBe(0);
		expect(await itemsOf(host)).toBe(2);
	});
});
