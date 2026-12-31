// HTTP checks of who comes and goes in guild and group chats (#1964): a
// player who was taken out or left loses reads, sends and the live updates at
// once; invites and their answers; who owns a group next; the size limit.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	GROUP_CHAT_DECLINE_DAYS,
	GROUP_CHAT_MAX_MEMBERS,
} from "@hype/contracts/group-chats-limits";
import {
	GroupChatMemberModel,
	GroupChatModel,
	GroupInviteModel,
	GroupMessageModel,
	GroupReadModel,
	GroupSignalModel,
	mongoose,
	NotificationModel,
} from "@hype/db";

import {
	add,
	askFirst,
	block,
	call,
	everyRequest,
	guildActor,
	guildOf,
	idsOf,
	joinGuild,
	lastAudience,
	list,
	membersOf,
	type Player,
	player,
	read,
	refused,
	say,
	seen,
	send,
	shutOut,
	start,
	textsOf,
	withTestDatabase,
} from "./group-chats-test-kit";

const { kickMember, leaveGuild, setMemberRank, transferOwnership } =
	await import("../../services/guilds/ranks");

setDefaultTimeout(60_000);
withTestDatabase();

const DAY_MS = 24 * 60 * 60 * 1000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

const kick = (owner: Player, chat: string, who: Player) =>
	call("DELETE", `/${chat}/members/${who.steamId}`, owner);

const answer = (who: Player, chat: string, word: "accept" | "decline") =>
	send("POST", `/group-chats/${chat}/invite/${word}`, who);

/** Bells about one chat that a player has not read yet. */
const bells = (who: Player, chat: string) =>
	NotificationModel.countDocuments({
		"payload.href": `/messages/group/${chat}`,
		read: false,
		recipientId: who.userId,
		type: "social.group_message",
	});

/** Unread notices that a player was asked into a group. */
const inviteBells = (who: Player, chat: string) =>
	NotificationModel.countDocuments({
		"payload.chatId": chat,
		read: false,
		recipientId: who.userId,
		type: "social.group_invite",
	});

describe("a player who is no longer in a group", () => {
	test("is shut out the moment the owner removes them", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		const message = await say(ben, id, "hi all");
		expect(await lastAudience(id)).toEqual(idsOf(ana, ben, cleo));

		await kick(ana, id, ben);
		// The one taken out hears of it, so that their open page closes.
		expect(await lastAudience(id)).toEqual(idsOf(ana, ben, cleo));
		await shutOut(ben, everyRequest(id, message.id, cleo));
		expect((await list(ben)).groups).toEqual([]);

		await say(ana, id, "without ben");
		expect(await lastAudience(id)).toEqual(idsOf(ana, cleo));
		await call("POST", `/${id}/typing`, ana);
		const typing = await GroupSignalModel.findOne({
			chatId: oid(id),
			kind: "typing",
		})
			.orFail()
			.lean();
		expect(typing.audience.map(String)).toEqual([cleo.id]);
		expect(await textsOf(cleo, id)).toEqual(["hi all", "without ben"]);
		expect(
			await GroupMessageModel.countDocuments({ senderId: ben.userId })
		).toBe(1);
	});

	test("is shut out after leaving, and is asked before coming back", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		const message = await say(ben, id, "bye");
		await call("POST", `/${id}/leave`, ben);
		expect(await lastAudience(id)).toEqual(idsOf(ana, ben, cleo));
		await shutOut(ben, everyRequest(id, message.id, cleo));
		await say(ana, id, "while ben is out");
		expect(await lastAudience(id)).toEqual(idsOf(ana, cleo));

		expect((await add(ana, id, [ben])).invited).toEqual([ben.steamId]);
		await refused(
			send("GET", `/group-chats/${id}`, ben),
			404,
			"CHAT_NOT_FOUND"
		);
		expect((await answer(ben, id, "accept")).status).toBe(200);
		// What they read before they left is not theirs any more either.
		expect(await textsOf(ben, id)).toEqual([]);
		await say(ana, id, "welcome back");
		expect(await textsOf(ben, id)).toEqual(["welcome back"]);
	});
});

describe("a player who is no longer in a guild", () => {
	test("loses the guild chat with the kick", async () => {
		const [owner, ben, cleo] = await Promise.all([
			player(),
			player(),
			player(),
		]);
		const guild = await guildOf(owner);
		await joinGuild(guild.tag, ben);
		await joinGuild(guild.tag, cleo);
		const message = await say(ben, "guild", "hello guild");
		expect(await lastAudience(guild.id)).toEqual(idsOf(owner, ben, cleo));

		await kickMember(guildActor(owner), guild.tag, ben.id);
		expect(await lastAudience(guild.id)).toEqual(idsOf(owner, ben, cleo));
		await shutOut(ben, [
			["GET", "/guild"],
			["GET", "/guild/members"],
			["GET", "/guild/typing"],
			["GET", `/guild/messages/${message.id}/reads`],
			["POST", "/guild/messages", { text: "let me in" }],
			["DELETE", `/guild/messages/${message.id}`],
			["PUT", "/guild/read", { seq: 1 }],
			["POST", "/guild/typing"],
			["PUT", "/guild/muted", { muted: true }],
		]);
		await say(owner, "guild", "without ben");
		expect(await lastAudience(guild.id)).toEqual(idsOf(owner, cleo));
	});

	test("loses it by leaving, and starts fresh when back", async () => {
		const [owner, ben] = await Promise.all([player(), player()]);
		const guild = await guildOf(owner);
		await joinGuild(guild.tag, ben);
		await say(ben, "guild", "one");
		await leaveGuild(guildActor(ben), guild.tag);
		await refused(
			send("GET", "/group-chats/guild", ben),
			404,
			"CHAT_NOT_FOUND"
		);
		await say(owner, "guild", "two");
		await joinGuild(guild.tag, ben);
		expect(await textsOf(ben, "guild")).toEqual([]);
		await say(owner, "guild", "three");
		expect(await textsOf(ben, "guild")).toEqual(["three"]);
	});

	test("has the chat of the new guild, not of the old one", async () => {
		const [one, two, ben] = await Promise.all([player(), player(), player()]);
		const first = await guildOf(one);
		const second = await guildOf(two);
		await joinGuild(first.tag, ben);
		await say(one, "guild", "in the first");
		await leaveGuild(guildActor(ben), first.tag);
		await joinGuild(second.tag, ben);
		await say(two, "guild", "in the second");
		expect(await textsOf(ben, "guild")).toEqual(["in the second"]);
	});
});

describe("a new rank in the guild", () => {
	test("reaches the open chat at once", async () => {
		const [owner, ben, cleo] = await Promise.all([
			player(),
			player(),
			player(),
		]);
		const guild = await guildOf(owner);
		await joinGuild(guild.tag, ben);
		await joinGuild(guild.tag, cleo);
		await say(cleo, "guild", "hello");
		const mayRemove = async () =>
			(await read(ben, "guild")).items.map((row) => row.canRemove);
		expect(await mayRemove()).toEqual([false]);

		const change = async (rank: "member" | "officer") => {
			await GroupSignalModel.deleteMany({ chatId: oid(guild.id) });
			await setMemberRank(guildActor(owner), guild.tag, ben.id, rank);
			expect(await lastAudience(guild.id)).toEqual(idsOf(owner, ben, cleo));
		};
		await change("officer");
		expect(await mayRemove()).toEqual([true]);
		await change("member");
		expect(await mayRemove()).toEqual([false]);
	});
});

describe("a silenced member", () => {
	test("who becomes the owner of the guild writes again (#4481)", async () => {
		const [owner, ben] = await Promise.all([player(), player()]);
		const guild = await guildOf(owner);
		await joinGuild(guild.tag, ben);
		await say(ben, "guild", "hi");
		await call("PUT", `/guild/members/${ben.steamId}/silenced`, owner, {
			silenced: true,
		});
		expect((await read(ben, "guild")).silenced).toBe(true);

		await transferOwnership(guildActor(owner), guild.tag, ben.id);
		expect((await read(ben, "guild")).silenced).toBe(false);
		await say(ben, "guild", "the owner speaks");
		expect(await textsOf(owner, "guild")).toContain("the owner speaks");
	});
});

describe("an invite", () => {
	test("shows the group's card and nothing said in it", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		await askFirst(ben);
		const done = await start(ana, [ben]);
		expect(done).toMatchObject({ added: [], invited: [ben.steamId] });
		await say(ana, done.id, "are you coming?");
		expect(await lastAudience(done.id)).toEqual(idsOf(ana));
		const { groups, invites } = await list(ben);
		expect(groups).toEqual([]);
		expect(invites).toMatchObject([
			{ by: { steamId: ana.steamId }, id: done.id, name: "Night crew" },
		]);
		expect(JSON.stringify(invites)).not.toContain("are you coming?");
		await refused(
			send("GET", `/group-chats/${done.id}`, ben),
			404,
			"CHAT_NOT_FOUND"
		);
		expect((await membersOf(ana, done.id)).invited).toMatchObject([
			{ steamId: ben.steamId },
		]);

		expect((await answer(ben, done.id, "accept")).status).toBe(200);
		expect(await textsOf(ben, done.id)).toEqual([]);
		await refused(answer(ben, done.id, "accept"), 404, "CHAT_NOT_FOUND");
	});

	test("that was declined is not sent again for a while", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		await askFirst(ben);
		const { id } = await start(ana, [ben]);
		expect((await answer(ben, id, "decline")).status).toBe(200);
		expect((await list(ben)).invites).toEqual([]);
		await refused(answer(ben, id, "accept"), 404, "CHAT_NOT_FOUND");
		// The owner is not told why.
		expect(await add(ana, id, [ben])).toEqual({
			added: [],
			id,
			invited: [],
			skipped: [ben.steamId],
		});
		await GroupInviteModel.updateOne(
			{ chatId: oid(id), userId: ben.userId },
			{
				$set: {
					at: new Date(Date.now() - (GROUP_CHAT_DECLINE_DAYS + 1) * DAY_MS),
				},
			}
		);
		expect((await add(ana, id, [ben])).invited).toEqual([ben.steamId]);
	});

	test("can be taken back by the owner", async () => {
		const [ana, ben] = await Promise.all([player(), player()]);
		await askFirst(ben);
		const { id } = await start(ana, [ben]);
		await kick(ana, id, ben);
		await refused(answer(ben, id, "accept"), 404, "CHAT_NOT_FOUND");
	});

	test("taken back still asks a player who left before", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		await call("POST", `/${id}/leave`, ben);
		expect((await add(ana, id, [ben])).invited).toEqual([ben.steamId]);
		await kick(ana, id, ben);
		const again = await add(ana, id, [ben]);
		expect(again.added).toEqual([]);
		expect(again.invited).toEqual([ben.steamId]);
		expect((await list(ben)).groups).toEqual([]);
	});

	test("is only for the player it names", async () => {
		const [ana, ben, eve] = await Promise.all([player(), player(), player()]);
		await askFirst(ben);
		const { id } = await start(ana, [ben]);
		await refused(answer(eve, id, "accept"), 404, "CHAT_NOT_FOUND");
		await refused(answer(eve, id, "decline"), 404, "CHAT_NOT_FOUND");
		expect((await list(ben)).invites).toHaveLength(1);
	});
});

describe("the owner of a group", () => {
	test("alone adds and removes players", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben]);
		await refused(
			send("POST", `/group-chats/${id}/members`, ben, {
				players: [cleo.steamId],
			}),
			403,
			"NOT_ALLOWED"
		);
		await refused(
			send("DELETE", `/group-chats/${id}/members/${ana.steamId}`, ben),
			403,
			"NOT_ALLOWED"
		);
		await refused(
			send("DELETE", `/group-chats/${id}/members/${cleo.steamId}`, ana),
			404,
			"PLAYER_NOT_FOUND"
		);
	});

	test("who leaves hands it to the longest member", async () => {
		const [ana, ben, cleo, dan] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
		]);
		const { id } = await start(ana, [ben]);
		await add(ana, id, [cleo]);
		await call("POST", `/${id}/leave`, ana);
		const { items } = await membersOf(cleo, id);
		expect(items.map((row) => [row.player.steamId, row.rank])).toEqual([
			[ben.steamId, "owner"],
			[cleo.steamId, "member"],
		]);
		expect((await read(ben, id)).rank).toBe("owner");
		expect((await add(ben, id, [dan])).added).toEqual([dan.steamId]);
		await kick(ben, id, cleo);
		await refused(
			send("GET", `/group-chats/${id}`, ana),
			404,
			"CHAT_NOT_FOUND"
		);
	});

	test("who is the last one out takes the group with them", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		await askFirst(cleo);
		const { id } = await start(ana, [ben, cleo]);
		const { seq } = await say(ana, id, "nobody will read this");
		await seen(ben, id, seq);
		await call("POST", `/${id}/leave`, ben);
		expect(await inviteBells(cleo, id)).toBe(1);
		await call("POST", `/${id}/leave`, ana);
		expect(await inviteBells(cleo, id)).toBe(0);
		const chatId = oid(id);
		expect(
			await Promise.all([
				GroupChatModel.countDocuments({ _id: chatId }),
				GroupChatMemberModel.countDocuments({ chatId }),
				GroupInviteModel.countDocuments({ chatId }),
				GroupMessageModel.countDocuments({ chatId }),
				GroupReadModel.countDocuments({ chatId }),
			])
		).toEqual([0, 0, 0, 0, 0]);
		await refused(answer(cleo, id, "accept"), 404, "CHAT_NOT_FOUND");
	});
});

describe("a full group", () => {
	test("counts open invites and takes nobody more", async () => {
		const [ana, ben, cleo, dan] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
		]);
		await askFirst(ben);
		const { id } = await start(ana, [ben]);
		const joinedAt = new Date();
		// One owner and one open invite are in already; one place stays free.
		await GroupChatMemberModel.insertMany(
			Array.from({ length: GROUP_CHAT_MAX_MEMBERS - 3 }, () => ({
				chatId: oid(id),
				joinedAt,
				kind: "group" as const,
				sinceSeq: 0,
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		const both = { players: [cleo.steamId, dan.steamId] };
		await refused(
			send("POST", `/group-chats/${id}/members`, ana, both),
			409,
			"GROUP_FULL"
		);
		await refused(
			send("GET", `/group-chats/${id}`, cleo),
			404,
			"CHAT_NOT_FOUND"
		);
		expect((await add(ana, id, [cleo])).added).toEqual([cleo.steamId]);
		await refused(
			send("POST", `/group-chats/${id}/members`, ana, {
				players: [dan.steamId],
			}),
			409,
			"GROUP_FULL"
		);
	});
});

describe("bells", () => {
	test("one per chat until it is read, none when muted", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		await call("PUT", `/${id}/muted`, cleo, { muted: true });
		await say(ana, id, "a secret plan");
		const { seq } = await say(ana, id, "more of it");
		expect(await bells(ben, id)).toBe(1);
		expect(await bells(cleo, id)).toBe(0);
		expect(await bells(ana, id)).toBe(0);
		const bell = await NotificationModel.findOne({
			recipientId: ben.userId,
			type: "social.group_message",
		})
			.orFail()
			.lean();
		expect(JSON.stringify(bell)).not.toContain("secret");
		await seen(ben, id, seq);
		expect(await bells(ben, id)).toBe(0);
	});

	test("end with a look at the chat when nothing unread is left", async () => {
		const [ana, ben, cleo] = await Promise.all([player(), player(), player()]);
		const { id } = await start(ana, [ben, cleo]);
		const sent = await say(ana, id, "wrong chat");
		await call("DELETE", `/${id}/messages/${sent.id}`, ana);
		expect(await bells(ben, id)).toBe(1);
		expect((await read(ben, id)).unread).toBe(0);
		expect(await bells(ben, id)).toBe(0);
		// The next message rings again, and that bell waits for the reader.
		await say(ana, id, "hello");
		expect((await read(ben, id)).unread).toBe(1);
		expect(await bells(ben, id)).toBe(1);
		await block(ben, ana);
		expect((await read(ben, id)).unread).toBe(0);
		expect(await bells(ben, id)).toBe(0);
		expect(await bells(cleo, id)).toBe(1);
	});
});
