// What the two hourly limits of groups count (#6692): players who got in or
// were asked and groups that were made, not what was refused or left out.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	GROUP_CHAT_ADDS_PER_HOUR,
	NEW_GROUP_CHATS_PER_HOUR,
} from "@hype/contracts/group-chats-limits";
import { RateLimitModel } from "@hype/db";

import {
	add,
	block,
	type Player,
	player,
	refused,
	send,
	start,
	withTestDatabase,
} from "./group-chats-test-kit";

setDefaultTimeout(60_000);
withTestDatabase();

const addsOf = (who: Player) => `social.group.add:u:${who.id}`;
const groupsOf = (who: Player) => `social.group.new:u:${who.id}`;

/** How much of a limit is used up in this hour. */
const used = async (key: string): Promise<number> =>
	(await RateLimitModel.findOne({ key }, { count: 1 }).lean())?.count ?? 0;

/** As if the player had used this much of a limit already. */
const use = (key: string, count: number) =>
	RateLimitModel.updateOne(
		{ key },
		{ $set: { count, resetAt: new Date(Date.now() + 30 * 60_000) } },
		{ upsert: true }
	);

/** SteamIDs without an account: a group leaves them out. */
const nobody = (count: number) =>
	Array.from({ length: count }, (_, i) => `${"9".repeat(14)}${100 + i}`);

const addIds = (who: Player, chat: string, players: readonly string[]) =>
	send("POST", `/group-chats/${chat}/members`, who, { players });

describe("players added in an hour", () => {
	test("a try that was too large leaves room for a smaller one", async () => {
		const [ana, ben, kim] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben]);
		const before = GROUP_CHAT_ADDS_PER_HOUR - 10;
		await use(addsOf(ana), before);
		await refused(addIds(ana, id, nobody(11)), 429, "RATE_LIMITED");
		expect(await used(addsOf(ana))).toBe(before);
		await add(ana, id, [kim]);
		expect(await used(addsOf(ana))).toBe(before + 1);
	});

	test("who was left out does not count", async () => {
		const [ana, ben, eve, kim] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
		]);
		const { id } = await start(ana, [ben]);
		expect(await used(addsOf(ana))).toBe(1);
		await block(ana, eve);
		const players = [eve.steamId, kim.steamId, ...nobody(3)];
		expect((await addIds(ana, id, players)).status).toBe(200);
		expect(await used(addsOf(ana))).toBe(2);
		// In the group already.
		await add(ana, id, [ben, kim]);
		expect(await used(addsOf(ana))).toBe(2);
	});

	test("a try that fails does not count", async () => {
		const [ana, ben, kim] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben]);
		await refused(addIds(ben, id, [kim.steamId]), 403, "NOT_ALLOWED");
		expect(await used(addsOf(ben))).toBe(0);
	});

	test("two tries at once do not pass the limit together", async () => {
		const [ana, ben, ...others] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
			player(),
			player(),
		]);
		const { id } = await start(ana, [ben]);
		await use(addsOf(ana), GROUP_CHAT_ADDS_PER_HOUR - 3);
		const ids = others.map((who) => who.steamId);
		const answers = await Promise.all([
			addIds(ana, id, ids.slice(0, 2)),
			addIds(ana, id, ids.slice(2)),
		]);
		expect(answers.map((res) => res.status).sort()).toEqual([200, 429]);
		expect(await used(addsOf(ana))).toBe(GROUP_CHAT_ADDS_PER_HOUR - 1);
	});
});

describe("groups started in an hour", () => {
	test("a group that was not made does not count", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const body = {
			name: "Night crew",
			pictureId: "0".repeat(32),
			players: [ben.steamId],
		};
		for (let tried = 0; tried <= NEW_GROUP_CHATS_PER_HOUR; tried += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: counted one by one
			await refused(
				send("POST", "/group-chats", ana, body),
				404,
				"PICTURE_NOT_FOUND"
			);
		}
		expect(await used(groupsOf(ana))).toBe(0);
		expect(await used(addsOf(ana))).toBe(0);
		await start(ana, [ben]);
		expect(await used(groupsOf(ana))).toBe(1);
		expect(await used(addsOf(ana))).toBe(1);
	});

	test("nor does one that had too many players for the hour", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		await use(addsOf(ana), GROUP_CHAT_ADDS_PER_HOUR);
		const body = { name: "Night crew", players: [ben.steamId] };
		await refused(send("POST", "/group-chats", ana, body), 429, "RATE_LIMITED");
		expect(await used(groupsOf(ana))).toBe(0);
		expect(await used(addsOf(ana))).toBe(GROUP_CHAT_ADDS_PER_HOUR);
	});
});
