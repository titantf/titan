// A message to a player who has the conversation open rings no bell at once,
// but a few seconds later if it is still unread (#6669). `runLateBells` is
// those seconds: the tests never wait for real.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { ConversationModel, NotificationModel } from "@hype/db";

import {
	block,
	call,
	guildOf,
	joinGuild,
	type Player,
	player,
	say,
	seen,
	start,
	withTestDatabase,
} from "./group-chats-test-kit";

const { lookLater, readLately, runLateBells } = await import(
	"../../services/social/late-bell"
);
const { sendPrivateMessage } = await import(
	"../../services/social/messages/send"
);

setDefaultTimeout(60_000);
withTestDatabase();

/** Unread message bells of a player, one per conversation. */
const bells = (who: Player) =>
	NotificationModel.countDocuments({
		read: false,
		recipientId: who.userId,
		type: { $in: ["social.group_message", "social.message"] },
	});

/** A chat of `writer` in which `reader` and `other` read the first message. */
async function openChat(kind: "group" | "guild") {
	const [writer, reader, other] = await Promise.all([
		player(),
		player(),
		player(),
	]);
	let chat = "guild";
	if (kind === "group") {
		chat = (await start(writer, [reader, other])).id;
	} else {
		const { tag } = await guildOf(writer);
		await joinGuild(tag, reader);
		await joinGuild(tag, other);
	}
	const { seq } = await say(writer, chat, "hello");
	await seen(reader, chat, seq);
	await seen(other, chat, seq);
	expect(await bells(reader)).toBe(0);
	return { chat, other, reader, writer };
}

for (const kind of ["group", "guild"] as const) {
	describe(`a ${kind} chat that is open`, () => {
		test("rings a little later, only for who did not read on", async () => {
			const { chat, other, reader, writer } = await openChat(kind);
			const { seq } = await say(writer, chat, "are you there?");
			expect(await bells(reader)).toBe(0);
			expect(await bells(other)).toBe(0);
			await seen(other, chat, seq);
			await runLateBells();
			expect(await bells(reader)).toBe(1);
			expect(await bells(other)).toBe(0);
			expect(await bells(writer)).toBe(0);
		});

		test("rings once for several messages", async () => {
			const { chat, reader, writer } = await openChat(kind);
			await say(writer, chat, "one");
			await say(writer, chat, "two");
			await runLateBells();
			expect(await bells(reader)).toBe(1);
		});

		test("stays silent for who muted it or blocked the writer", async () => {
			const { chat, other, reader, writer } = await openChat(kind);
			await say(writer, chat, "are you there?");
			await call("PUT", `/${chat}/muted`, reader, { muted: true });
			await block(other, writer);
			await runLateBells();
			expect(await bells(reader)).toBe(0);
			expect(await bells(other)).toBe(0);
		});
	});
}

test("nobody hears later of a group they left, or a removed message", async () => {
	const { chat, other, reader, writer } = await openChat("group");
	const { id } = await say(writer, chat, "wrong chat");
	await call("DELETE", `/${chat}/messages/${id}`, writer);
	await runLateBells();
	expect(await bells(reader)).toBe(0);

	await say(writer, chat, "are you there?");
	await call("POST", `/${chat}/leave`, reader);
	await runLateBells();
	expect(await bells(reader)).toBe(0);
	expect(await bells(other)).toBe(1);
});

describe("an open conversation with one player", () => {
	/** `reader` has just read the first message of `writer`. */
	async function opened() {
		const [writer, reader] = await Promise.all([player(), player()]);
		await sendPrivateMessage(writer.userId, reader.userId, "hello");
		await NotificationModel.deleteMany({ recipientId: reader.userId });
		await ConversationModel.updateOne(
			{ partnerId: writer.userId, userId: reader.userId },
			{ $set: { readAt: new Date(), readSeq: 1, unread: 0 } }
		);
		return { reader, writer };
	}

	test("rings later, once for several messages", async () => {
		const { reader, writer } = await opened();
		await sendPrivateMessage(writer.userId, reader.userId, "one");
		await sendPrivateMessage(writer.userId, reader.userId, "two");
		expect(await bells(reader)).toBe(0);
		await runLateBells();
		expect(await bells(reader)).toBe(1);
	});

	test("stays silent when the writer was blocked meanwhile", async () => {
		const { reader, writer } = await opened();
		await sendPrivateMessage(writer.userId, reader.userId, "one");
		await block(reader, writer);
		await runLateBells();
		expect(await bells(reader)).toBe(0);
	});
});

test("a look that fails stops neither the server nor the next look", async () => {
	const ran: string[] = [];
	lookLater(() => Promise.reject(new Error("The database is away.")));
	lookLater(() => {
		ran.push("next");
		return Promise.resolve();
	});
	expect(ran).toEqual([]);
	await runLateBells();
	expect(ran).toEqual(["next"]);
	await runLateBells();
	expect(ran).toEqual(["next"]);
});

test("a conversation counts as open for a minute after a read", () => {
	const now = Date.now();
	expect(readLately(new Date(now - 59_000), now)).toBe(true);
	expect(readLately(new Date(now - 61_000), now)).toBe(false);
	expect(readLately(null, now)).toBe(false);
	expect(readLately(undefined, now)).toBe(false);
});
