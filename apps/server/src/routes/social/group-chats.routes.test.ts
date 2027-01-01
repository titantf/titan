// HTTP checks of guild and group chats (#1964): who gets in at all, what a
// new member sees, blocked players, silence and removal by rank, limits.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	GROUP_CHATS_PER_PLAYER,
	GROUP_MESSAGES_PER_MINUTE,
	NEW_GROUP_CHATS_PER_HOUR,
} from "@hype/contracts/group-chats-limits";
import {
	GroupChatMemberModel,
	GroupMessageModel,
	mongoose,
	NotificationModel,
} from "@hype/db";

import {
	add,
	block,
	everyRequest,
	guildActor,
	guildOf,
	joinGuild,
	list,
	membersOf,
	type Player,
	player,
	read,
	refused,
	say,
	send,
	shutOut,
	start,
	textsOf,
	withTestDatabase,
} from "./group-chats-test-kit";

const { kickMember, leaveGuild } = await import("../../services/guilds/ranks");

setDefaultTimeout(60_000);
withTestDatabase();

const silence = (who: Player, other: Player, silenced = true) =>
	send("PUT", `/group-chats/guild/members/${other.steamId}/silenced`, who, {
		silenced,
	});

const remove = (who: Player, chat: string, id: string) =>
	send("DELETE", `/group-chats/${chat}/messages/${id}`, who);

const write = (who: Player, chat: string, text = "hello") =>
	send("POST", `/group-chats/${chat}/messages`, who, { text });

/** An owner, an officer and a member in one guild, and an outsider. */
async function crew() {
	const [owner, officer, member, other] = await Promise.all([
		player(),
		player(),
		player(),
		player(),
	]);
	const guild = await guildOf(owner);
	await joinGuild(guild.tag, officer, "officer");
	await joinGuild(guild.tag, member);
	return { guild, member, officer, other, owner };
}

describe("who is not in a chat", () => {
	test("gets 404 from every route of a group, staff too", async () => {
		const [ana, ben, eve, kim] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
		]);
		const { id } = await start(ana, [ben]);
		const message = await say(ana, id, "just us");
		const requests = everyRequest(id, message.id, kim);
		await shutOut(eve, requests);
		await shutOut(kim, requests, "admin");
		expect(await textsOf(ben, id)).toEqual(["just us"]);
		expect((await list(eve)).groups).toEqual([]);
	});

	test("gets the same answer for an id that does not exist", async () => {
		const [eve, kim] = await Promise.all([player(), player()]);
		const none = String(new mongoose.Types.ObjectId());
		await shutOut(eve, everyRequest(none, none, kim));
	});

	test("cannot use a guild's id, not even as a member", async () => {
		const { guild, member, other } = await crew();
		const message = await say(member, "guild", "in the guild");
		await shutOut(member, everyRequest(guild.id, message.id, other));
		const { chat } = await read(member, "guild");
		expect(chat).toMatchObject({ id: guild.id, kind: "guild", ref: "guild" });
	});

	test("has no guild chat without a guild", async () => {
		const { member, other } = await crew();
		const message = await say(member, "guild", "in the guild");
		await refused(
			send("GET", "/group-chats/guild", other),
			404,
			"CHAT_NOT_FOUND"
		);
		await refused(remove(other, "guild", message.id), 404, "CHAT_NOT_FOUND");
		expect((await list(other)).guild).toBeNull();
	});

	test("cannot reach a message through another chat", async () => {
		const [ana, ben, eve] = await Promise.all([player(), player(), player()]);
		const theirs = await start(ana, [ben]);
		const message = await say(ana, theirs.id, "just us");
		const mine = await start(eve, [ben]);
		await refused(remove(eve, mine.id, message.id), 404, "MESSAGE_NOT_FOUND");
		await refused(
			send("GET", `/group-chats/${mine.id}/messages/${message.id}/reads`, eve),
			404,
			"MESSAGE_NOT_FOUND"
		);
	});
});

describe("a chat", () => {
	test("shows a new member of a group only what comes after", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben]);
		await say(ana, id, "before one");
		const old = await say(ben, id, "before two");
		await add(ana, id, [cleo]);
		const fresh = await read(cleo, id);
		expect(fresh).toMatchObject({ items: [], nextBefore: null, unread: 0 });
		expect((await list(cleo)).groups[0]?.last).toBeNull();
		await say(ana, id, "after");
		expect(await textsOf(cleo, id)).toEqual(["after"]);
		expect(await textsOf(ben, id)).toHaveLength(3);
		await refused(remove(cleo, id, old.id), 404, "MESSAGE_NOT_FOUND");
	});

	test("shows a new member of a guild only what comes after", async () => {
		const { guild, member, other, owner } = await crew();
		await say(owner, "guild", "before");
		await joinGuild(guild.tag, other);
		await say(owner, "guild", "after");
		expect(await textsOf(other, "guild")).toEqual(["after"]);
		// Was in all along, but opens the chat for the first time now.
		expect(await textsOf(member, "guild")).toEqual(["before", "after"]);
	});

	test("hides a blocked player's messages from the blocker only", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		await say(cleo, id, "from cleo");
		await block(ana, ben);
		await NotificationModel.deleteMany({ recipientId: ana.userId });
		await say(ben, id, "from ben");
		await say(ana, id, "from ana");
		expect(await textsOf(ana, id)).toEqual(["from cleo", "from ana"]);
		expect(await textsOf(ben, id)).toHaveLength(3);
		expect(await textsOf(cleo, id)).toHaveLength(3);
		const [row] = (await list(ana)).groups;
		expect(row).toMatchObject({ last: { text: "from ana" } });
		expect(
			await NotificationModel.countDocuments({ recipientId: ana.userId })
		).toBe(0);
	});

	test("does not take in a player who blocked the owner", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		await block(ben, ana);
		const done = await start(ana, [ben, cleo]);
		expect(done).toMatchObject({
			added: [cleo.steamId],
			invited: [],
			skipped: [ben.steamId],
		});
	});

	test("takes nothing from a banned player, who can still read", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const { id } = await start(ana, [ben]);
		const as = { banned: true };
		const body = { text: "still here" };
		const path = `/group-chats/${id}`;
		expect((await send("POST", `${path}/messages`, ben, body, as)).status).toBe(
			403
		);
		expect((await send("POST", `${path}/typing`, ben, {}, as)).status).toBe(
			403
		);
		expect((await send("GET", path, ben, {}, as)).status).toBe(200);
	});
});

describe("silence and removal", () => {
	test("silence follows the ranks of kicking", async () => {
		const { member, officer, owner } = await crew();
		await refused(silence(member, officer), 403, "NOT_ALLOWED");
		await refused(silence(officer, owner), 403, "NOT_ALLOWED");
		await refused(silence(officer, officer), 403, "NOT_ALLOWED");
		expect((await silence(owner, officer)).status).toBe(200);
		expect((await silence(officer, member)).status).toBe(200);
		const { items } = await membersOf(member, "guild");
		expect(
			items.map((row) => [row.rank, row.silenced, row.canSilence])
		).toEqual([
			["owner", false, false],
			["officer", true, false],
			["member", true, false],
		]);
	});

	test("a silenced member reads but does not write or type", async () => {
		const { member, officer } = await crew();
		await silence(officer, member);
		await say(officer, "guild", "calm down");
		await refused(write(member, "guild"), 403, "SILENCED");
		await refused(
			send("POST", "/group-chats/guild/typing", member),
			403,
			"SILENCED"
		);
		expect((await read(member, "guild")).silenced).toBe(true);
		expect(await textsOf(member, "guild")).toEqual(["calm down"]);
		await silence(officer, member, false);
		expect((await write(member, "guild")).status).toBe(200);
	});

	test("leaving the guild and coming back does not end a silence", async () => {
		const { guild, member, officer, owner } = await crew();
		await silence(officer, member);
		await kickMember(guildActor(owner), guild.tag, member.id);
		await joinGuild(guild.tag, member);
		await refused(write(member, "guild"), 403, "SILENCED");
	});

	test("nobody is silenced in a group", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const { id } = await start(ana, [ben]);
		await refused(
			send("PUT", `/group-chats/${id}/members/${ben.steamId}/silenced`, ana, {
				silenced: true,
			}),
			403,
			"NOT_ALLOWED"
		);
	});

	test("messages in a guild are removed down the ranks", async () => {
		const { guild, member, officer, owner } = await crew();
		const top = await say(owner, "guild", "from the owner");
		const middle = await say(officer, "guild", "from the officer");
		const low = await say(member, "guild", "from the member");
		await refused(remove(member, "guild", middle.id), 403, "NOT_ALLOWED");
		await refused(remove(officer, "guild", top.id), 403, "NOT_ALLOWED");
		expect((await remove(officer, "guild", low.id)).status).toBe(200);
		expect((await remove(owner, "guild", middle.id)).status).toBe(200);
		const { items } = await read(member, "guild");
		expect(items.map((row) => [row.removed, row.text])).toEqual([
			[true, ""],
			[true, ""],
			[false, "from the owner"],
		]);
		// Gone is gone: the second time there is nothing to remove.
		await refused(remove(owner, "guild", low.id), 404, "MESSAGE_NOT_FOUND");
		const last = await say(member, "guild", "and I am off");
		await kickMember(guildActor(owner), guild.tag, member.id);
		expect((await remove(officer, "guild", last.id)).status).toBe(200);
	});

	test("in a group the owner removes any, the others their own", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const { id } = await start(ana, [ben]);
		const hers = await say(ana, id, "from ana");
		const one = await say(ben, id, "from ben");
		const two = await say(ben, id, "from ben again");
		await refused(remove(ben, id, hers.id), 403, "NOT_ALLOWED");
		expect((await remove(ben, id, one.id)).status).toBe(200);
		expect((await remove(ana, id, two.id)).status).toBe(200);
		expect(await textsOf(ben, id)).toEqual(["from ana", "", ""]);
	});

	test("a guild chat has no owner's actions", async () => {
		const { other, owner } = await crew();
		await refused(
			send("POST", "/group-chats/guild/leave", owner),
			400,
			"GUILD_CHAT"
		);
		await refused(
			send("PATCH", "/group-chats/guild", owner, { name: "Ours" }),
			400,
			"GUILD_CHAT"
		);
		await refused(
			send("POST", "/group-chats/guild/members", owner, {
				players: [other.steamId],
			}),
			400,
			"GUILD_CHAT"
		);
	});
});

test("text for the old guild is not sent to the new one (#6691)", async () => {
	const [ana, kim, ben] = await Promise.all([player(), player(), player()]);
	const first = await guildOf(ana);
	const second = await guildOf(kim);
	await joinGuild(first.tag, ben);
	const before = (await read(ben, "guild")).chat.id;
	await leaveGuild(guildActor(ben), first.tag);
	await joinGuild(second.tag, ben);
	const after = (await read(ben, "guild")).chat.id;
	expect(after).not.toBe(before);
	const sendTo = (chatId: string) =>
		send("POST", `/group-chats/guild/messages?chatId=${chatId}`, ben, {
			text: "our plan",
		});
	await refused(sendTo(before), 404, "CHAT_NOT_FOUND");
	expect(await textsOf(kim, "guild")).toEqual([]);
	expect(await textsOf(ana, "guild")).toEqual([]);
	expect((await sendTo(after)).status).toBe(200);
	// A page from before the id was sent does not say what it has open.
	expect((await write(ben, "guild", "hello all")).status).toBe(200);
	expect(await textsOf(kim, "guild")).toEqual(["our plan", "hello all"]);
});

describe("limits", () => {
	test("a player sends so many messages a minute, over all chats", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const first = await start(ana, [ben]);
		const second = await start(ana, [ben]);
		for (let sent = 0; sent < GROUP_MESSAGES_PER_MINUTE; sent += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: counted one by one
			await say(ana, sent % 2 === 0 ? first.id : second.id, `line ${sent}`);
		}
		await refused(write(ana, first.id), 429, "RATE_LIMITED");
		expect(
			await GroupMessageModel.countDocuments({ senderId: ana.userId })
		).toBe(GROUP_MESSAGES_PER_MINUTE);
	});

	test("a player starts so many groups an hour", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		for (let made = 0; made < NEW_GROUP_CHATS_PER_HOUR; made += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: counted one by one
			await start(ana, [ben]);
		}
		const body = { name: "One more", players: [ben.steamId] };
		const over = await send("POST", "/group-chats", ana, body);
		expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(3000);
		await refused(over, 429, "RATE_LIMITED");
	});

	test("a player is in so many groups; more of them have to ask", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const joinedAt = new Date();
		await GroupChatMemberModel.insertMany(
			Array.from({ length: GROUP_CHATS_PER_PLAYER }, () => ({
				chatId: new mongoose.Types.ObjectId(),
				joinedAt,
				kind: "group" as const,
				sinceSeq: 0,
				userId: ben.userId,
			}))
		);
		const body = { name: "One more", players: [ana.steamId] };
		await refused(
			send("POST", "/group-chats", ben, body),
			409,
			"TOO_MANY_GROUPS"
		);
		const done = await start(ana, [ben]);
		expect(done.invited).toEqual([ben.steamId]);
		await refused(
			send("POST", `/group-chats/${done.id}/invite/accept`, ben),
			409,
			"TOO_MANY_GROUPS"
		);
	});

	test("the same key sends one message", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		const { id } = await start(ana, [ben]);
		const key = crypto.randomUUID();
		const again = () =>
			send(
				"POST",
				`/group-chats/${id}/messages`,
				ana,
				{ text: "once" },
				{ key }
			);
		expect((await again()).status).toBe(200);
		expect((await again()).status).toBe(200);
		expect(await textsOf(ben, id)).toEqual(["once"]);
	});
});
